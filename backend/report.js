// Сводка за период: что закрыто, кому сколько платить, сколько уже оплачено.
// from и to — моменты времени (ISO), to не включается. Границы суток считает страница
// по часам пользователя, поэтому даты в сводке совпадают с датами в истории.
const { pool } = require('./db');

async function buildReport(from, to) {
  // Задача закрыта, когда её последний раз перевели в «Выполнена». Если сразу в «Оплачена» — тогда.
  const { rows } = await pool.query(`
    SELECT t.id, t.code, t.title, t.status, t.price, t.currency, t.assignee,
           COALESCE(e.done_at, e.paid_at, t.updated_at) AS closed_at,
           CASE WHEN t.status = 'paid' THEN COALESCE(e.paid_at, t.updated_at) END AS paid_at
      FROM tasks t
      LEFT JOIN LATERAL (
        SELECT max(created_at) FILTER (WHERE new_value = 'done') AS done_at,
               max(created_at) FILTER (WHERE new_value = 'paid') AS paid_at
          FROM task_events WHERE task_id = t.id AND field = 'status'
      ) e ON true
     WHERE t.status IN ('done', 'paid')
     ORDER BY closed_at, t.id`);
  const { rows: [counts] } = await pool.query(`
    SELECT count(*) FILTER (WHERE kind = 'created')::int AS created,
           count(*) FILTER (WHERE field = 'status' AND new_value = 'review')::int AS submitted,
           count(*) FILTER (WHERE field = 'status' AND new_value = 'rework')::int AS returned
      FROM task_events WHERE created_at >= $1 AND created_at < $2`, [from, to]);

  const within = (at) => at && at >= from && at < to;
  const all = rows.map((t) => ({ ...t, price: Number(t.price) }));
  const tasks = all.filter((t) => within(t.closed_at));

  const people = new Map();
  for (const t of tasks) {
    const name = t.assignee.trim() || 'Без исполнителя';
    const key = name.toLowerCase();
    const p = people.get(key) ?? { name, count: 0, total: 0, to_pay: 0, paid: 0 };
    p.count += 1;
    p.total += t.price;
    p[t.status === 'paid' ? 'paid' : 'to_pay'] += t.price;
    people.set(key, p);
  }
  const sum = (list) => Math.round(list.reduce((s, t) => s + t.price, 0) * 100) / 100;
  const cents = (n) => Math.round(n * 100) / 100;
  const total = (list) => ({ count: list.length, sum: sum(list) });
  return {
    from, to, tasks,
    people: [...people.values()]
      .map((p) => ({ ...p, total: cents(p.total), to_pay: cents(p.to_pay), paid: cents(p.paid) }))
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'ru')),
    totals: {
      closed: total(tasks),
      to_pay: total(tasks.filter((t) => t.status === 'done')),
      paid: total(tasks.filter((t) => t.status === 'paid')),
    },
    counts: { ...counts, closed: tasks.length },
    // Чтобы долг за прошлые периоды и оплата по ним не потерялись.
    earlier: {
      to_pay: total(all.filter((t) => t.status === 'done' && t.closed_at < from)),
      paid_now: total(all.filter((t) => within(t.paid_at) && t.closed_at < from)),
    },
  };
}

module.exports = { buildReport };
