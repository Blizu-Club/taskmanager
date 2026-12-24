// Уведомления в Telegram: бот пишет в чат команды о важных событиях в задачах.
// Включаются переменными окружения (см. README, раздел «Уведомления в Telegram»):
//   TELEGRAM_BOT_TOKEN — токен бота от @BotFather;
//   TELEGRAM_CHAT_ID   — id чата или группы;
//   TELEGRAM_THREAD_ID — id темы, если в группе включены темы (необязательно);
//   PUBLIC_URL         — адрес трекера, чтобы в сообщении была ссылка на задачу.
// Без токена и чата уведомления просто выключены. Ошибка Telegram не ломает сохранение задачи.
const { STATUS_LABEL } = require('./constants');

const TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const CHAT_ID = process.env.TELEGRAM_CHAT_ID || '';
const THREAD_ID = Number(process.env.TELEGRAM_THREAD_ID) || undefined;
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
const enabled = Boolean(TOKEN && CHAT_ID);

// О каких новых статусах сообщать. «В работе» не шлём: об этом сообщает «взял(а) задачу».
const STATUS_ICON = { review: '👀', rework: '🔧', done: '✅', paid: '💸' };

// Сообщение уходит с parse_mode HTML, поэтому всё, что ввели люди, экранируем.
const esc = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Ключ и название задачи, ключ — ссылкой на её страницу: …/tickets/pm-99.
function taskLink(task) {
  const name = `${esc(task.code)} ${esc(task.title)}`;
  if (!PUBLIC_URL) return `<b>${name}</b>`;
  return `<a href="${esc(`${PUBLIC_URL}/tickets/${task.code.toLowerCase()}`)}">${name}</a>`;
}

// Картинка в тексте — это ссылка вида ![](/api/files/…), в Telegram она бесполезна.
const preview = (body) => {
  const text = body.replace(/!\[[^\]]*\]\([^)]*\)/g, '[картинка]');
  return esc(text.length > 300 ? `${text.slice(0, 300)}…` : text);
};

async function send(text) {
  if (!enabled) return;
  try {
    const res = await fetch(`https://api.telegram.org/bot${TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: CHAT_ID,
        message_thread_id: THREAD_ID,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(5000),
    });
    // В лог пишем только ответ Telegram: в адресе запроса токен, его не печатаем.
    if (!res.ok) console.error(`Telegram: ${res.status} ${await res.text()}`);
  } catch (err) {
    console.error(`Telegram: ${err.name}`);
  }
}

// Функции ниже вызываются после сохранения и не ждут ответа Telegram: пользователь не ждёт бота.
function created(task, user) {
  send(`🆕 ${esc(user.name)} создал(а) задачу\n${taskLink(task)}`);
}

function changes(old, task, user, comment = '') {
  if (!old.assignee && task.assignee) {
    const self = task.assignee === user.name;
    send(self
      ? `🙋 ${esc(user.name)} взял(а) задачу\n${taskLink(task)}`
      : `👤 ${esc(user.name)} назначил(а) ${esc(task.assignee)}\n${taskLink(task)}`);
  }
  if (old.status !== task.status && STATUS_ICON[task.status]) {
    send(`${STATUS_ICON[task.status]} ${taskLink(task)}\n${esc(STATUS_LABEL[old.status])} → <b>${esc(STATUS_LABEL[task.status])}</b> · ${esc(user.name)}`
      + (comment ? `\n${preview(comment)}` : ''));
  }
}

function comment(task, body, user) {
  send(`💬 ${esc(user.name)} в ${taskLink(task)}:\n${preview(body)}`);
}

module.exports = { enabled, created, changes, comment };
