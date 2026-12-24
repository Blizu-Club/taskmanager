// Проверка полей задачи, которые прислала страница или MCP-сервер.
const { STATUSES, PROJECTS, STAGES, STORY_POINTS, PRIORITIES, CURRENCIES } = require('./constants');

// Проверяет поля задачи. partial = true — для изменения (можно прислать
// только часть полей), false — для создания (название обязательно).
function validateTask(body, partial) {
  if (!body || typeof body !== 'object') return { error: 'Ожидается JSON с полями задачи' };
  const data = {};

  if ('title' in body || !partial) {
    if (typeof body.title !== 'string' || !body.title.trim()) return { error: 'Название обязательно' };
    if (body.title.length > 200) return { error: 'Название длиннее 200 символов' };
    data.title = body.title.trim();
  }
  if ('description' in body) {
    if (typeof body.description !== 'string') return { error: 'Описание должно быть строкой' };
    if (body.description.length > 10000) return { error: 'Описание длиннее 10000 символов' };
    data.description = body.description.trim();
  }
  if ('price' in body) {
    const price = Number(body.price);
    if (body.price === '' || body.price === null || !Number.isFinite(price) || price < 0) {
      return { error: 'Цена должна быть неотрицательным числом' };
    }
    if (price > 9999999999) return { error: 'Слишком большая цена' };
    data.price = Math.round(price * 100) / 100;
  }
  if ('assignee' in body) {
    if (typeof body.assignee !== 'string') return { error: 'Исполнитель должен быть строкой' };
    if (body.assignee.length > 100) return { error: 'Имя исполнителя длиннее 100 символов' };
    data.assignee = body.assignee.trim();
  }
  if ('status' in body) {
    if (!STATUSES.includes(body.status)) return { error: `Статус должен быть одним из: ${STATUSES.join(', ')}` };
    data.status = body.status;
  }
  if ('project' in body) {
    if (body.project === 'ПМ') body.project = 'PM'; // так проект назывался до TT-84
    if (!PROJECTS.includes(body.project)) return { error: `Проект должен быть одним из: ${PROJECTS.join(', ')}` };
    data.project = body.project;
  }
  if ('stage' in body) {
    if (!STAGES.includes(body.stage)) return { error: `Этап должен быть одним из: ${STAGES.join(', ')}` };
    data.stage = body.stage;
  }
  // TT-15: категорий много и появляются новые, поэтому без жёсткого списка — как у assignee.
  if ('category' in body) {
    if (typeof body.category !== 'string') return { error: 'Категория должна быть строкой' };
    if (body.category.length > 100) return { error: 'Категория длиннее 100 символов' };
    data.category = body.category.trim();
  }
  // TT-16: null или '' — «не оценено», иначе число из STORY_POINTS. Форма присылает строку "5".
  if ('complexity' in body) {
    if (body.complexity === null || body.complexity === '') {
      data.complexity = null;
    } else {
      const sp = Number(body.complexity);
      if (!STORY_POINTS.includes(sp)) return { error: `Сложность должна быть одной из: ${STORY_POINTS.join(', ')}` };
      data.complexity = sp;
    }
  }
  if ('priority' in body) {
    if (!PRIORITIES.includes(body.priority)) return { error: `Важность должна быть одной из: ${PRIORITIES.join(', ')}` };
    data.priority = body.priority;
  }
  // «Зависит от»: ключи других задач через запятую, например «PM-45, PM-116».
  if ('depends_on' in body) {
    if (typeof body.depends_on !== 'string') return { error: '«Зависит от» должно быть строкой' };
    if (body.depends_on.length > 500) return { error: '«Зависит от» длиннее 500 символов' };
    data.depends_on = body.depends_on.trim();
  }
  // Срок: null или '' — без срока, иначе дата «ГГГГ-ММ-ДД» (так её присылает <input type="date">).
  if ('due_date' in body) {
    if (body.due_date === null || body.due_date === '') {
      data.due_date = null;
    } else {
      // Сверяем дату с самой собой после разбора: так отсекаются «2026-02-30» и «2026-13-01».
      const parsed = typeof body.due_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.due_date)
        && new Date(`${body.due_date}T00:00:00Z`);
      const ok = parsed && !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(body.due_date);
      if (!ok) return { error: 'Срок должен быть датой в формате ГГГГ-ММ-ДД' };
      data.due_date = body.due_date;
    }
  }
  if ('currency' in body) {
    if (!CURRENCIES.includes(body.currency)) return { error: `Валюта должна быть одной из: ${CURRENCIES.join(', ')}` };
    data.currency = body.currency;
  }

  if (partial && Object.keys(data).length === 0) return { error: 'Нет полей для изменения' };
  return { data };
}

module.exports = { validateTask };
