// Связи между задачами. Хранятся один раз, а видны в обеих карточках:
// «PM-1 блокирует PM-2» в PM-2 читается как «заблокирована задачей PM-1».
const { CLOSED } = require('./constants');
const { parseList } = require('./keys');

// Добавляет к задачам связи:
//   links        — все связи: { id, type, direction: 'out' | 'in', task };
//   dependencies — от каких задач зависит; id = null, если ключа в трекере нет;
//   blocks       — какие задачи ждут эту;
//   blocked      — true, если задача не закончена и ждёт хотя бы одну незаконченную.
async function withLinks(db, rows) {
  if (!rows.length) return [];
  const { rows: links } = await db.query(
    `SELECT l.id, l.type, l.from_id, l.to_id,
            json_build_object('id', f.id, 'code', f.code, 'title', f.title, 'status', f.status) AS from_task,
            json_build_object('id', t.id, 'code', t.code, 'title', t.title, 'status', t.status) AS to_task
       FROM task_links l JOIN tasks f ON f.id = l.from_id JOIN tasks t ON t.id = l.to_id
      WHERE l.from_id = ANY($1) OR l.to_id = ANY($1)
      ORDER BY l.id`,
    [rows.map((t) => t.id)],
  );
  const byTask = new Map(rows.map((t) => [t.id, []]));
  for (const l of links) {
    byTask.get(l.from_id)?.push({ id: l.id, type: l.type, direction: 'out', task: l.to_task });
    byTask.get(l.to_id)?.push({ id: l.id, type: l.type, direction: 'in', task: l.from_task });
  }
  return rows.map((row) => {
    const own = byTask.get(row.id);
    const blockers = own.filter((l) => l.type === 'blocks' && l.direction === 'in').map((l) => l.task);
    const missing = parseList(row.depends_on).map((code) => ({ id: null, code, title: null, status: null }));
    return {
      ...row,
      price: Number(row.price), // NUMERIC приходит из pg строкой
      depends_on: [...blockers, ...missing].map((t) => t.code).join(', '),
      links: own,
      dependencies: [...blockers, ...missing],
      blocks: own.filter((l) => l.type === 'blocks' && l.direction === 'out').map((l) => l.task),
      blocked: !CLOSED.includes(row.status) && blockers.some((t) => !CLOSED.includes(t.status)),
    };
  });
}

module.exports = { withLinks };
