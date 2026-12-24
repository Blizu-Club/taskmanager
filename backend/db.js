// Подключение к базе. Отдельный файл, чтобы им пользовались и сервер (server.js),
// и команда управления пользователями (users.js).
const { Pool, types } = require('pg');

// Дата без времени (DATE, например срок задачи) приходит строкой «2026-12-31», как в базе.
// Иначе pg превратил бы её в Date с часовым поясом, и на границе суток дата могла бы съехать.
types.setTypeParser(1082, (value) => value);

const pool = new Pool({
  host: process.env.DB_HOST || 'db',
  port: Number(process.env.DB_PORT || 5432),
  user: process.env.DB_USER || 'tasktracker',
  password: process.env.DB_PASSWORD || 'tasktracker',
  database: process.env.DB_NAME || 'tasktracker',
});

// Выполняет work(client) в транзакции: BEGIN … COMMIT, при ошибке — ROLLBACK.
async function inTransaction(work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { pool, inTransaction };
