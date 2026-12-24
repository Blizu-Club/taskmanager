// История задачи. Каждая запись хранит, что изменилось, кто изменил и кто был исполнителем.
// user = null — запись сделал сам трекер (например, PR влили на GitHub).
function addEvent(client, task, user, event) {
  return client.query(
    `INSERT INTO task_events (task_id, user_id, author, assignee, kind, field, old_value, new_value, body)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id, kind, field, old_value, new_value, body, author, assignee, created_at`,
    [task.id, user?.id ?? null, user?.name ?? 'Трекер', task.assignee, event.kind,
      event.field ?? null, event.old ?? null, event.new ?? null, event.body ?? null],
  );
}

module.exports = { addEvent };
