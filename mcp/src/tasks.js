// Pure helpers: finding a task by its key, choosing the next key, text for the model.
// No network here, so all of it is covered by unit tests.

export const STATUSES = ['new', 'in_progress', 'review', 'done'];
export const PROJECTS = ['ПМ', 'SB', 'TT'];
export const STAGES = ['Пилот 0.9', 'Этап 2', 'Бэклог'];
export const PRIORITIES = ['critical', 'high', 'normal', 'low'];
export const STORY_POINTS = [1, 2, 3, 5, 8, 13];

// People type "PM-41" on an English keyboard; the key in the tracker is Cyrillic "ПМ-41".
const LATIN_PREFIXES = { PM: 'ПМ' };

// "ПМ-41", "pm-41", "PM 41", "#ПМ-41" → "ПМ-41". A plain number → task id.
export function parseRef(ref) {
  const text = String(ref ?? '').trim().replace(/^#/, '');
  if (/^\d+$/.test(text)) return { id: Number(text) };
  const m = text.match(/^([A-Za-zА-Яа-яЁё]{1,6})\s*-?\s*(\d{1,5})$/u);
  if (!m) return null;
  const prefix = m[1].toUpperCase();
  return { code: `${LATIN_PREFIXES[prefix] ?? prefix}-${Number(m[2])}` };
}

export function findTask(tasks, ref) {
  const parsed = parseRef(ref);
  if (!parsed) return null;
  if (parsed.id) return tasks.find((t) => t.id === parsed.id) ?? null;
  return tasks.find((t) => t.code === parsed.code) ?? null;
}

// Next free key in a project: the largest number among existing keys + 1.
export function nextCode(tasks, project) {
  const prefix = `${project}-`;
  let max = 0;
  for (const t of tasks) {
    if (t.code?.startsWith(prefix)) max = Math.max(max, Number(t.code.slice(prefix.length)));
  }
  return `${project}-${max + 1}`;
}

// A title that already starts with a key ("TT-7 Fix login") is left as it is.
export const hasCode = (title) => /^[A-Za-zА-Яа-яЁё]{1,6}-\d{1,5}(?![\dA-Za-zА-Яа-яЁё])/u.test(title.trim());

export const dueDate = (task) => (task.due_date ? String(task.due_date).slice(0, 10) : null);

export function isOverdue(task, today) {
  const due = dueDate(task);
  return Boolean(due && due < today && task.status !== 'done');
}

const label = (task) => task.code ?? `#${task.id}`;
// The key is already the first word of the title: "ПМ-41 Схема БД" → "Схема БД".
const bareTitle = (task) => (task.code && task.title?.startsWith(task.code) ? task.title.slice(task.code.length).trim() : task.title);

// One line per task: enough for the model to answer "what is open" without a second call.
export function taskLine(task, today) {
  const parts = [
    `${label(task)} ${bareTitle(task)}`,
    `project ${task.project}`,
    task.status,
    task.priority,
    task.assignee ? `assignee ${task.assignee}` : 'no assignee',
  ];
  if (Number(task.price)) parts.push(`${Number(task.price)} ${task.currency}`);
  if (task.complexity) parts.push(`${task.complexity} SP`);
  const due = dueDate(task);
  if (due) parts.push(isOverdue(task, today) ? `OVERDUE since ${due}` : `due ${due}`);
  if (task.blocked) parts.push(`blocked by ${task.dependencies.filter((d) => d.status !== 'done' && d.id).map((d) => d.code).join(', ')}`);
  return parts.join(' · ');
}

export function taskDetails(task, events, today) {
  const lines = [
    taskLine(task, today),
    `id ${task.id} · stage ${task.stage}${task.category ? ` · category ${task.category}` : ''}`,
    `created ${task.created_at} · updated ${task.updated_at}`,
    '',
    task.description ? `Description:\n${task.description}` : 'No description.',
  ];
  if (task.dependencies.length) {
    lines.push('', 'Depends on:');
    for (const d of task.dependencies) lines.push(`- ${d.code}${d.id ? ` ${bareTitle(d)} (${d.status})` : ' (no such task)'}`);
  }
  if (task.blocks.length) {
    lines.push('', 'Waiting for this task:');
    for (const b of task.blocks) lines.push(`- ${label(b)} ${bareTitle(b)} (${b.status})`);
  }
  if (events?.length) {
    lines.push('', 'History and comments (oldest first):');
    for (const e of events) lines.push(`- ${String(e.created_at).slice(0, 16).replace('T', ' ')} ${e.author}: ${eventText(e)}`);
  }
  return lines.join('\n');
}

function eventText(e) {
  if (e.kind === 'created') return 'created the task';
  if (e.kind === 'comment') return `commented: ${e.body}`;
  return `${e.field}: "${e.old_value ?? ''}" → "${e.new_value ?? ''}"`;
}

// What needs attention, per project: the answer to "what's burning?".
export function boardSummary(tasks, today, me) {
  const out = [];
  for (const project of PROJECTS) {
    const own = tasks.filter((t) => t.project === project);
    if (!own.length) continue;
    const count = (status) => own.filter((t) => t.status === status).length;
    out.push(`## ${project}: ${own.length} tasks — new ${count('new')}, in progress ${count('in_progress')}, review ${count('review')}, done ${count('done')}`);

    const open = own.filter((t) => t.status !== 'done');
    const groups = [
      ['Overdue', open.filter((t) => isOverdue(t, today))],
      ['Critical and not done', open.filter((t) => t.priority === 'critical')],
      ['Waiting for review', own.filter((t) => t.status === 'review')],
      ['Blocked', open.filter((t) => t.blocked)],
      ['Free and ready to take', own.filter((t) => t.status === 'new' && !t.assignee && !t.blocked)],
    ];
    if (me) groups.unshift([`Assigned to ${me.name}`, open.filter((t) => t.assignee === me.name)]);
    for (const [title, list] of groups) {
      if (!list.length) continue;
      out.push(`${title} (${list.length}):`);
      for (const t of list.slice(0, 10)) out.push(`- ${taskLine(t, today)}`);
      if (list.length > 10) out.push(`- …and ${list.length - 10} more`);
    }
    out.push('');
  }
  return out.length ? out.join('\n').trim() : 'The tracker has no tasks yet.';
}
