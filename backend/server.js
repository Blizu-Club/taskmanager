// REST API трекера. Части поменьше вынесены в отдельные файлы:
// schema.js — таблицы, validate.js — проверка полей, links.js — связи, files.js — вложения,
// pulls.js — PR с GitHub, report.js — сводка, notify.js — Telegram.
const express = require('express');
const { pool, inTransaction } = require('./db');
const auth = require('./auth');
const notify = require('./notify');
const { STATUSES, CLOSED, PROJECTS, STAGES, PRIORITIES, LINK_TYPES } = require('./constants');
const { initDb } = require('./schema');
const { validateTask } = require('./validate');
const { splitTitle, parseRef, parseList, nextCode } = require('./keys');
const { addEvent } = require('./events');
const { withLinks } = require('./links');
const { filesRouter, listFiles, attachFromText, cleanFiles } = require('./files');
const { PullError, listPulls, addPull, removePull, refreshOpenPulls } = require('./pulls');
const { buildReport } = require('./report');
const { walletError } = require('./wallet');

const PORT = Number(process.env.PORT || 3000);
const MAX_COMMENT = 5000;

// TT-17: витрина — сначала критичные, внутри одной важности дороже выше, потом новее.
// array_position даёт номер важности в списке PRIORITIES (1 — critical), по нему и сортируем.
// Список в SQL собирается из констант кода (не из запроса пользователя), поэтому подстановка безопасна.
const ORDER_BY = `array_position(ARRAY[${PRIORITIES.map((p) => `'${p}'`).join(', ')}], priority), price DESC, id DESC`;

// Задача по номеру из базы или по ключу: 41, PM-41, pm-41, ПМ-41.
async function findTask(db, raw) {
  const ref = parseRef(raw);
  if (!ref) return null;
  const { rows } = ref.id
    ? await db.query('SELECT * FROM tasks WHERE id = $1', [ref.id])
    : await db.query('SELECT * FROM tasks WHERE code = $1 OR $1 = ANY(old_codes) ORDER BY (code = $1) DESC LIMIT 1', [ref.code]);
  return rows[0] || null;
}

// ---------- История ----------
// Поля, изменения которых записываются в историю.
const TRACKED = ['title', 'description', 'price', 'assignee', 'status', 'project', 'stage',
  'category', 'complexity', 'priority', 'currency', 'due_date', 'code'];
const asText = (value) => (value == null ? '' : String(value));
// Цена из базы приходит строкой «40.00», из формы — числом 40: сравниваем как числа.
const sameValue = (field, a, b) => (field === 'price' ? Number(a) === Number(b) : asText(a) === asText(b));
const priceText = (value) => String(Number(value));

const publicUser = (u) => ({ id: u.id, login: u.login, name: u.name, is_admin: u.is_admin, wallet: u.wallet, wallet_network: u.wallet_network });

const app = express();
app.use(express.json({ limit: '100kb' }));

// Кто делает запрос: req.user — пользователь или null.
app.use(async (req, res, next) => {
  try {
    req.user = await auth.currentUser(pool, req);
    next();
  } catch (err) {
    next(err);
  }
});

// Менять задачи могут только вошедшие, удалять — только администратор.
const requireUser = (req, res, next) =>
  (req.user ? next() : res.status(401).json({ error: 'Войдите, чтобы изменять задачи' }));
const requireAdmin = (req, res, next) =>
  (req.user?.is_admin ? next() : res.status(403).json({ error: 'Это может сделать только администратор' }));

// ---------- Вход ----------
// Настоящий адрес клиента приходит в X-Real-IP: его ставит общий прокси lessons-proxy
// на сервере или локальный прокси из docker-compose.local.yml. Порт 3000 наружу
// не публикуется: из интернета до бэкенда доходят только через прокси,
// а он записывает этот заголовок сам, поверх присланного клиентом.
const clientIp = (req) => req.headers['x-real-ip'] || req.socket.remoteAddress || '';

app.post('/api/login', async (req, res, next) => {
  const ip = clientIp(req);
  if (auth.loginLocked(ip)) {
    return res.status(429).json({ error: 'Слишком много попыток. Попробуйте через 15 минут' });
  }
  const login = typeof req.body?.login === 'string' ? req.body.login.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!login || !password) return res.status(400).json({ error: 'Введите логин и пароль' });
  try {
    const { rows } = await pool.query('SELECT * FROM users WHERE login = $1', [login]);
    const user = rows[0];
    if (!user || !(await auth.verifyPassword(password, user.password_hash))) {
      auth.loginFailed(ip);
      return res.status(401).json({ error: 'Неверный логин или пароль' });
    }
    auth.loginSucceeded(ip);
    await auth.createSession(pool, req, res, user.id);
    res.json({ user: publicUser(user) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/logout', async (req, res, next) => {
  try {
    await auth.destroySession(pool, req, res);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

app.get('/api/me', (req, res) => res.json({ user: req.user ? publicUser(req.user) : null }));

// Важные действия со своим аккаунтом требуют текущий пароль: чужой человек за открытым ноутбуком
// их не сделает. Отвечает сам и возвращает false, если пароль неверный.
async function confirmPassword(req, res, password) {
  const ip = clientIp(req);
  if (auth.loginLocked(ip)) {
    res.status(429).json({ error: 'Слишком много попыток. Попробуйте через 15 минут' });
    return false;
  }
  const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  if (rows.length && typeof password === 'string' && (await auth.verifyPassword(password, rows[0].password_hash))) return true;
  auth.loginFailed(ip);
  res.status(400).json({ error: 'Текущий пароль неверный' });
  return false;
}

app.post('/api/me/password', requireUser, async (req, res, next) => {
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (password.length < 10) return res.status(400).json({ error: 'Новый пароль — не короче 10 символов' });
  if (password.length > 200) return res.status(400).json({ error: 'Новый пароль слишком длинный' });
  try {
    if (!(await confirmPassword(req, res, req.body.current))) return;
    await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [await auth.hashPassword(password), req.user.id]);
    await auth.destroyOtherSessions(pool, req, req.user.id);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

// Свой кошелёк меняет только владелец. Чужой не может поменять даже администратор.
app.post('/api/me/wallet', requireUser, async (req, res, next) => {
  const wallet = typeof req.body?.wallet === 'string' ? req.body.wallet.trim() : '';
  const network = wallet ? String(req.body.network ?? '') : '';
  const error = walletError(network, wallet);
  if (error) return res.status(400).json({ error });
  try {
    if (!(await confirmPassword(req, res, req.body.current))) return;
    await pool.query(
      `UPDATE users SET wallet = $1, wallet_network = $2, wallet_changed_at = now()
        WHERE id = $3 AND (wallet, wallet_network) <> ($1, $2)`,
      [wallet, network, req.user.id],
    );
    res.json({ user: publicUser({ ...req.user, wallet, wallet_network: network }) });
  } catch (err) {
    next(err);
  }
});

app.get('/api/health', async (req, res, next) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// TT-19: фильтры для GET /api/tasks. Для каждого — список допустимых значений.
const LIST_FILTERS = { project: PROJECTS, stage: STAGES, priority: PRIORITIES, status: STATUSES };

// Собирает WHERE из параметров запроса, например ?project=PM&stage=Пилот 0.9&free=1.
// Имена колонок берутся только из кода, значения идут параметрами $1, $2… — SQL-инъекции нет.
function buildFilters(query) {
  const where = [];
  const params = [];
  for (const [field, allowed] of Object.entries(LIST_FILTERS)) {
    if (!(field in query)) continue;
    if (!allowed.includes(query[field])) {
      return { error: `Фильтр ${field} должен быть одним из: ${allowed.join(', ')}` };
    }
    params.push(query[field]);
    where.push(`${field} = $${params.length}`);
  }
  if ('category' in query) {
    if (typeof query.category !== 'string') return { error: 'Фильтр category должен быть строкой' };
    params.push(query.category);
    where.push(`category = $${params.length}`);
  }
  // free=1 — свободные задачи: без исполнителя и в статусе «Новая».
  if ('free' in query) {
    if (query.free !== '1' && query.free !== '0') return { error: 'Фильтр free должен быть 1 или 0' };
    if (query.free === '1') where.push(`assignee = '' AND status = 'new'`);
  }
  // ready=1 — «можно брать»: «Новая» и все зависимости готовы. Блокеры считаются после запроса.
  if ('ready' in query) {
    if (query.ready !== '1' && query.ready !== '0') return { error: 'Фильтр ready должен быть 1 или 0' };
    if (query.ready === '1') where.push(`status = 'new'`);
  }
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params, ready: query.ready === '1' };
}

app.get('/api/tasks', async (req, res, next) => {
  const { sql, params, ready, error } = buildFilters(req.query);
  if (error) return res.status(400).json({ error });
  try {
    const { rows } = await pool.query(`SELECT * FROM tasks ${sql} ORDER BY ${ORDER_BY}`, params);
    const tasks = await withLinks(pool, rows);
    res.json(ready ? tasks.filter((t) => !t.blocked) : tasks);
  } catch (err) {
    next(err);
  }
});

// Обёртка для запросов к одной задаче: находит её и отвечает 404, если такой нет.
const withTask = (handler) => async (req, res, next) => {
  try {
    const task = await findTask(pool, req.params.ref);
    if (!task) return res.status(404).json({ error: 'Задача не найдена' });
    await handler(req, res, task);
  } catch (err) {
    next(err);
  }
};

app.get('/api/tasks/:ref', withTask(async (req, res, task) => {
  res.json((await withLinks(pool, [task]))[0]);
}));

// Ошибка, текст которой можно показать пользователю.
class UserError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ---------- Связи ----------
async function addLink(client, from, to, type, user) {
  if (from.id === to.id) throw new UserError(400, 'Задачу нельзя связать с самой собой');
  // «Связана» без направления, поэтому обратная связь — та же самая. У остальных она противоречит первой.
  const { rows } = await client.query(
    'SELECT from_id FROM task_links WHERE type = $3 AND ((from_id = $1 AND to_id = $2) OR (from_id = $2 AND to_id = $1))',
    [from.id, to.id, type],
  );
  if (rows.length) {
    throw new UserError(409, rows[0].from_id === from.id || type === 'relates'
      ? 'Такая связь уже есть'
      : 'Эти задачи уже связаны в обратную сторону');
  }
  await client.query('INSERT INTO task_links (from_id, to_id, type) VALUES ($1, $2, $3)', [from.id, to.id, type]);
  await logLink(client, from, to, type, user, 'new');
}

// Связь видна в обеих карточках, поэтому и запись появляется в истории обеих.
async function logLink(client, from, to, type, user, side) {
  await addEvent(client, from, user, { kind: 'changed', field: `link_${type}_out`, [side]: to.code });
  await addEvent(client, to, user, { kind: 'changed', field: `link_${type}_in`, [side]: from.code });
}

// «Зависит от» списком ключей: так связи задаёт MCP-сервер. Список заменяет прежний целиком.
async function setDependencies(client, task, text, user) {
  const { rows: current } = await client.query(
    `SELECT l.id AS link_id, t.* FROM task_links l JOIN tasks t ON t.id = l.from_id WHERE l.to_id = $1 AND l.type = 'blocks'`,
    [task.id],
  );
  const known = parseList(task.depends_on); // ключи, которых нет в трекере, остались от старых задач
  const wanted = [];
  const missing = [];
  for (const code of parseList(text)) {
    const other = await findTask(client, code);
    if (other) wanted.push(other);
    else if (known.includes(code)) missing.push(code);
    else throw new UserError(400, `Задачи ${code} нет в трекере`);
  }
  for (const old of current.filter((c) => !wanted.some((w) => w.id === c.id))) {
    await client.query('DELETE FROM task_links WHERE id = $1', [old.link_id]);
    await logLink(client, old, task, 'blocks', user, 'old');
  }
  for (const other of wanted.filter((w) => !current.some((c) => c.id === w.id))) {
    await addLink(client, other, task, 'blocks', user);
  }
  await client.query('UPDATE tasks SET depends_on = $1 WHERE id = $2', [missing.join(', '), task.id]);
}

app.post('/api/tasks/:ref/links', requireUser, withTask(async (req, res, task) => {
  const { type, direction, task: otherRef } = req.body || {};
  if (!LINK_TYPES.includes(type)) return res.status(400).json({ error: `Тип связи должен быть одним из: ${LINK_TYPES.join(', ')}` });
  const other = await findTask(pool, otherRef ?? '');
  if (!other) return res.status(404).json({ error: `Задачи ${String(otherRef ?? '').slice(0, 30)} нет в трекере` });
  const [from, to] = direction === 'in' ? [other, task] : [task, other];
  await inTransaction((client) => addLink(client, from, to, type, req.user));
  res.status(201).json((await withLinks(pool, [task]))[0]);
}));

app.delete('/api/tasks/:ref/links/:id', requireUser, withTask(async (req, res, task) => {
  await inTransaction(async (client) => {
    const { rows } = await client.query(
      'DELETE FROM task_links WHERE id = $1 AND (from_id = $2 OR to_id = $2) RETURNING *',
      [Number(req.params.id) || 0, task.id],
    );
    if (!rows.length) throw new UserError(404, 'Связь не найдена');
    const [from, to] = await Promise.all([rows[0].from_id, rows[0].to_id].map((id) => findTask(pool, id)));
    await logLink(client, from, to, rows[0].type, req.user, 'old');
  });
  res.json((await withLinks(pool, [task]))[0]);
}));

// ---------- Создание и изменение ----------
// Читает задачу и блокирует её до конца транзакции (FOR UPDATE):
// пока мы сравниваем и сохраняем, никто другой эту задачу не изменит.
async function lockTask(client, ref) {
  const task = await findTask(client, ref);
  if (!task) return null;
  const { rows } = await client.query('SELECT * FROM tasks WHERE id = $1 FOR UPDATE', [task.id]);
  return rows[0] || null;
}

// Сохраняет изменённые поля и пишет каждое изменение в историю. Возвращает задачу после изменения.
// comment — пояснение к новому статусу, хранится в той же записи истории.
async function applyChanges(client, old, data, user, comment = '') {
  // Задачу вернули в «Новые» — она снова свободна. Форма присылает и прежнего исполнителя,
  // поэтому оставляем только того, кого выбрали заново.
  const cancelled = data.status === 'new' && old.status !== 'new';
  if (cancelled && (data.assignee ?? old.assignee) === old.assignee) data = { ...data, assignee: '' };

  // Сохраняем и пишем в историю только то, что действительно поменялось.
  const fields = Object.keys(data).filter((f) => !sameValue(f, old[f], data[f]));
  if (!fields.length) return old;

  // Другой проект — другой ключ. Старый запоминаем: по нему задача тоже открывается.
  if (fields.includes('project')) {
    data = { ...data, code: await nextCode(client, data.project), old_codes: [...old.old_codes, old.code] };
    fields.push('code', 'old_codes');
  }

  // Имена колонок берутся только из проверенного объекта data, значения идут параметрами.
  const sets = fields.map((field, i) => `${field} = $${i + 1}`);
  sets.push('updated_at = now()');
  const { rows } = await client.query(
    `UPDATE tasks SET ${sets.join(', ')} WHERE id = $${fields.length + 1} RETURNING *`,
    [...fields.map((f) => data[f]), old.id],
  );
  for (const field of fields) {
    if (!TRACKED.includes(field)) continue;
    const [before, after] = field === 'price'
      ? [priceText(old[field]), priceText(data[field])]
      : [asText(old[field]), asText(data[field])];
    await addEvent(client, rows[0], user, {
      kind: 'changed', field, old: before, new: after, body: field === 'status' && comment ? comment : null,
    });
  }
  return rows[0];
}


app.post('/api/tasks', requireUser, async (req, res, next) => {
  const { data, error } = validateTask(req.body, false);
  if (error) return res.status(400).json({ error });
  const { depends_on: dependsOn, ...task } = data;
  task.project ??= 'PM';
  try {
    const created = await inTransaction(async (client) => {
      // Ключ выдаёт трекер. Если название начинается со свободного ключа этого проекта, берём его.
      const next = await nextCode(client, task.project);
      const key = splitTitle(task.title);
      const own = key && key.prefix === task.project && key.title;
      task.code = own && !(await findTask(client, key.code)) ? key.code : next;
      if (own) task.title = key.title;

      // Вставляем только присланные поля, для остальных база подставит DEFAULT.
      const fields = Object.keys(task);
      const { rows } = await client.query(
        `INSERT INTO tasks (${fields.join(', ')}) VALUES (${fields.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`,
        fields.map((f) => task[f]),
      );
      await addEvent(client, rows[0], req.user, { kind: 'created' });
      if (rows[0].status !== 'new') {
        await addEvent(client, rows[0], req.user, { kind: 'changed', field: 'status', old: 'new', new: rows[0].status });
      }
      if (dependsOn) await setDependencies(client, rows[0], dependsOn, req.user);
      await attachFromText(client, rows[0].id, req.user, rows[0].description);
      return rows[0];
    });
    notify.created(created, req.user);
    res.status(201).json((await withLinks(pool, [created]))[0]);
  } catch (err) {
    next(err);
  }
});

app.patch('/api/tasks/:ref', requireUser, async (req, res, next) => {
  const { data, error } = validateTask(req.body, true);
  if (error) return res.status(400).json({ error });
  const comment = typeof req.body.comment === 'string' ? req.body.comment.trim() : '';
  if (comment.length > MAX_COMMENT) return res.status(400).json({ error: `Комментарий длиннее ${MAX_COMMENT} символов` });
  const { depends_on: dependsOn, ...fields } = data;

  try {
    const result = await inTransaction(async (client) => {
      const old = await lockTask(client, req.params.ref);
      if (!old) throw new UserError(404, 'Задача не найдена');
      const task = await applyChanges(client, old, fields, req.user, comment);
      if (dependsOn !== undefined) await setDependencies(client, task, dependsOn, req.user);
      await attachFromText(client, task.id, req.user, `${task.description}\n${comment}`);
      return { old, task };
    });
    notify.changes(result.old, result.task, req.user, comment);
    res.json((await withLinks(pool, [await findTask(pool, result.task.id)]))[0]);
  } catch (err) {
    next(err);
  }
});

// «Взять задачу»: исполнителем становится вошедший, «Новая» переходит в «В работе».
// Отдельный запрос, а не PATCH: если двое нажмут одновременно, задачу получит один, второй увидит ошибку.
app.post('/api/tasks/:ref/take', requireUser, async (req, res, next) => {
  try {
    const result = await inTransaction(async (client) => {
      const old = await lockTask(client, req.params.ref);
      if (!old) throw new UserError(404, 'Задача не найдена');
      if (CLOSED.includes(old.status)) throw new UserError(409, 'Задача уже закончена');
      if (old.assignee && old.assignee !== req.user.name) throw new UserError(409, `Задачу уже взял(а) ${old.assignee}`);
      const data = { assignee: req.user.name };
      if (old.status === 'new') data.status = 'in_progress';
      return { old, task: await applyChanges(client, old, data, req.user) };
    });
    notify.changes(result.old, result.task, req.user);
    res.json((await withLinks(pool, [result.task]))[0]);
  } catch (err) {
    next(err);
  }
});

// ---------- История и чат ----------
// Все записи задачи от старых к новым. Чат — это записи kind = 'comment'
// и смены статуса с пояснением (body). Смотреть можно без входа, как и задачи.
app.get('/api/tasks/:ref/events', withTask(async (req, res, task) => {
  const { rows } = await pool.query(
    `SELECT id, kind, field, old_value, new_value, body, author, assignee, created_at
       FROM task_events WHERE task_id = $1 ORDER BY created_at, id`,
    [task.id],
  );
  res.json(rows);
}));

app.post('/api/tasks/:ref/comments', requireUser, withTask(async (req, res, task) => {
  const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
  if (!body) return res.status(400).json({ error: 'Сообщение пустое' });
  if (body.length > MAX_COMMENT) return res.status(400).json({ error: `Сообщение длиннее ${MAX_COMMENT} символов` });
  const event = await inTransaction(async (client) => {
    const { rows } = await addEvent(client, task, req.user, { kind: 'comment', body });
    await attachFromText(client, task.id, req.user, body);
    return rows[0];
  });
  notify.comment(task, body, req.user);
  res.status(201).json(event);
}));

// ---------- Вложения и PR ----------
app.use('/api/files', filesRouter({ requireUser, findTask }));

app.get('/api/tasks/:ref/files', withTask(async (req, res, task) => res.json(await listFiles(task.id))));

app.get('/api/tasks/:ref/pulls', withTask(async (req, res, task) => {
  res.json(await listPulls(task.id, { force: Boolean(req.user) && req.query.refresh === '1' }));
}));

app.post('/api/tasks/:ref/pulls', requireUser, withTask(async (req, res, task) => {
  try {
    res.status(201).json(await addPull(task, req.user, req.body?.url));
  } catch (err) {
    if (!(err instanceof PullError)) throw err;
    res.status(400).json({ error: err.message });
  }
}));

app.delete('/api/tasks/:ref/pulls/:id', requireUser, withTask(async (req, res, task) => {
  if (!(await removePull(task, req.user, Number(req.params.id) || 0))) return res.status(404).json({ error: 'PR не найден' });
  res.status(204).end();
}));

// ---------- Сводка ----------
app.get('/api/report', async (req, res, next) => {
  const from = new Date(String(req.query.from));
  const to = new Date(String(req.query.to));
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) {
    return res.status(400).json({ error: 'Укажите период: дата «с» не позже даты «по»' });
  }
  try {
    res.json(await buildReport(from, to));
  } catch (err) {
    next(err);
  }
});

// Имена пользователей: подсказки в поле «Исполнитель».
app.get('/api/users', async (req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT name FROM users ORDER BY name');
    res.json(rows.map((u) => u.name));
  } catch (err) {
    next(err);
  }
});

// ---------- Оплата ----------
// Исполнитель в задаче — это имя, поэтому и кошелёк ищем по имени. Если двух людей зовут
// одинаково, кошелёк не показываем: лучше спросить, чем перевести деньги не тому.
app.get('/api/wallets', requireUser, requireAdmin, async (req, res, next) => {
  try {
    const { rows } = await pool.query(`
      SELECT min(name) AS name, min(wallet) AS wallet, min(wallet_network) AS network, min(wallet_changed_at) AS changed_at
        FROM users GROUP BY lower(trim(name)) HAVING count(*) = 1 AND min(wallet) <> ''`);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

// Отметить перевод: все задачи из него разом становятся «Оплачена». Сам перевод трекер не видит,
// его делает человек в своём кошельке. Если за это время задачи изменились, не отмечаем ничего.
app.post('/api/payments', requireUser, requireAdmin, async (req, res, next) => {
  const codes = Array.isArray(req.body?.tasks) ? [...new Set(req.body.tasks.map(String))].sort() : [];
  const amount = Number(req.body?.amount);
  if (!codes.length || codes.length > 200 || !(amount > 0)) return res.status(400).json({ error: 'Нет задач к оплате' });
  try {
    const changed = await inTransaction(async (client) => {
      const tasks = [];
      for (const code of codes) tasks.push(await lockTask(client, code));
      const names = new Set(tasks.map((t) => t?.assignee.trim().toLowerCase()));
      const cents = tasks.reduce((sum, t) => sum + Math.round(Number(t?.price) * 100), 0);
      if (tasks.some((t) => t?.status !== 'done') || names.size !== 1 || cents !== Math.round(amount * 100)) {
        throw new UserError(409, 'Задачи изменились, пока окно было открыто. Обновите сводку и проверьте сумму');
      }
      const comment = `Перевод ${priceText(amount)} USDT, задач: ${tasks.length}`;
      const result = [];
      for (const old of tasks) result.push({ old, task: await applyChanges(client, old, { status: 'paid' }, req.user, comment) });
      return result;
    });
    for (const { old, task } of changed) notify.changes(old, task, req.user, '');
    res.json({ paid: changed.length });
  } catch (err) {
    next(err);
  }
});

app.delete('/api/tasks/:ref', requireUser, requireAdmin, withTask(async (req, res, task) => {
  // Вместе с задачей удалится её история, и суммы в сводке перестанут сходиться.
  if (CLOSED.includes(task.status)) {
    return res.status(409).json({ error: 'Выполненные и оплаченные задачи не удаляются: по ним считается сводка' });
  }
  await pool.query('DELETE FROM tasks WHERE id = $1', [task.id]);
  res.status(204).end();
}));

app.use('/api', (req, res) => res.status(404).json({ error: 'Не найдено' }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof UserError) return res.status(err.status).json({ error: err.message });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Слишком большой запрос. Файлы принимаются до 10 МБ' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Некорректный JSON' });
  console.error(err);
  res.status(500).json({ error: 'Внутренняя ошибка сервера' });
});

initDb()
  .then(() => app.listen(PORT, () => {
    console.log(`Backend слушает порт ${PORT}`);
    // Ошибка фоновой работы не должна останавливать сервер.
    const every = (minutes, work) => setInterval(() => work().catch((err) => console.error(err)), minutes * 60 * 1000).unref();
    every(15, refreshOpenPulls);
    every(60, cleanFiles);
    console.log(notify.enabled ? 'Уведомления в Telegram включены' : 'Уведомления в Telegram выключены');
  }))
  .catch((err) => {
    console.error('Не удалось подключиться к базе:', err);
    process.exit(1);
  });

process.on('SIGTERM', () => pool.end().finally(() => process.exit(0)));
