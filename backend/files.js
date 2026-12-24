// Вложения. Файл лежит в папке UPLOADS_DIR под случайным именем, сведения о нём — в таблице files.
const crypto = require('crypto');
const fs = require('fs/promises');
const path = require('path');
const express = require('express');
const { pool } = require('./db');
const { addEvent } = require('./events');

const DIR = process.env.UPLOADS_DIR || '/data/uploads';
const MAX_FILE = 10 * 1024 * 1024;
const MAX_TOTAL = 1024 * 1024 * 1024; // на сервере живут и другие проекты: весь диск не занимаем
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

// Тип определяем по содержимому, а не по имени: под видом картинки не пройдёт страница со скриптом.
function detectType(buffer) {
  const head = buffer.subarray(0, 12).toString('latin1');
  if (head.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (head.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (head.startsWith('GIF87a') || head.startsWith('GIF89a')) return 'image/gif';
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'image/webp';
  if (head.startsWith('%PDF-')) return 'application/pdf';
  return 'application/octet-stream';
}

const publicFile = (f) => ({ id: f.id, name: f.name, type: f.type, size: f.size, url: `/api/files/${f.id}`, user_id: f.user_id, created_at: f.created_at });

async function listFiles(taskId) {
  const { rows } = await pool.query('SELECT * FROM files WHERE task_id = $1 ORDER BY created_at, id', [taskId]);
  return rows.map(publicFile);
}

// Картинку вставляют в текст до сохранения задачи, поэтому сначала файл ничей.
// Когда текст сохранён, привязываем к задаче файлы, на которые он ссылается.
async function attachFromText(client, taskId, user, text) {
  const ids = [...String(text || '').matchAll(/\/api\/files\/([0-9a-f-]{36})/g)].map((m) => m[1]).filter((id) => UUID.test(id));
  if (ids.length) {
    await client.query('UPDATE files SET task_id = $1 WHERE id = ANY($2::uuid[]) AND task_id IS NULL AND user_id = $3', [taskId, ids, user.id]);
  }
}

async function removeFile(id) {
  await pool.query('DELETE FROM files WHERE id = $1', [id]);
  await fs.rm(path.join(DIR, id), { force: true });
}

// Файлы, которые так и не попали в сохранённый текст, и файлы удалённых задач.
async function cleanFiles() {
  const { rows } = await pool.query(`SELECT id FROM files WHERE task_id IS NULL AND created_at < now() - interval '1 day'`);
  for (const { id } of rows) await removeFile(id);
}

function filesRouter({ requireUser, findTask }) {
  const router = express.Router();

  // Тело запроса — сам файл, имя в адресе: ?name=скриншот.png&task=PM-41 (задача необязательна).
  router.post('/', requireUser, express.raw({ type: () => true, limit: MAX_FILE }), async (req, res, next) => {
    try {
      if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Файл пустой' });
      const task = req.query.task ? await findTask(pool, req.query.task) : null;
      if (req.query.task && !task) return res.status(404).json({ error: 'Задача не найдена' });
      const { rows: [{ total }] } = await pool.query('SELECT COALESCE(SUM(size), 0)::bigint AS total FROM files');
      if (Number(total) + req.body.length > MAX_TOTAL) return res.status(507).json({ error: 'Место для вложений закончилось' });

      const id = crypto.randomUUID();
      const name = path.basename(String(req.query.name || 'файл')).replace(/[\u0000-\u001f]/g, '').slice(0, 200) || 'файл';
      await fs.mkdir(DIR, { recursive: true });
      await fs.writeFile(path.join(DIR, id), req.body);
      const { rows } = await pool.query(
        'INSERT INTO files (id, task_id, user_id, name, type, size) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
        [id, task?.id ?? null, req.user.id, name, detectType(req.body), req.body.length],
      );
      if (task) await addEvent(pool, task, req.user, { kind: 'changed', field: 'file', new: name });
      res.status(201).json(publicFile(rows[0]));
    } catch (err) {
      next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const { rows } = UUID.test(req.params.id) ? await pool.query('SELECT * FROM files WHERE id = $1', [req.params.id]) : { rows: [] };
      if (!rows.length) return res.status(404).json({ error: 'Файл не найден' });
      const file = rows[0];
      const inline = file.type.startsWith('image/') || file.type === 'application/pdf';
      res.set({
        'Content-Type': file.type,
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'public, max-age=31536000, immutable',
      });
      res.send(await fs.readFile(path.join(DIR, file.id)));
    } catch (err) {
      next(err);
    }
  });

  // Удалить может тот, кто загрузил, или администратор.
  router.delete('/:id', requireUser, async (req, res, next) => {
    try {
      const { rows } = UUID.test(req.params.id) ? await pool.query('SELECT * FROM files WHERE id = $1', [req.params.id]) : { rows: [] };
      if (!rows.length) return res.status(404).json({ error: 'Файл не найден' });
      if (rows[0].user_id !== req.user.id && !req.user.is_admin) return res.status(403).json({ error: 'Удалить может тот, кто загрузил, или администратор' });
      await removeFile(rows[0].id);
      if (rows[0].task_id) {
        const task = await findTask(pool, rows[0].task_id);
        await addEvent(pool, task, req.user, { kind: 'changed', field: 'file', old: rows[0].name });
      }
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = { filesRouter, listFiles, attachFromText, cleanFiles, detectType };
