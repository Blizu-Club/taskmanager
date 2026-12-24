import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider.jsx';
import { byDue, byPriority, formatMoney, isClosed, isReady, PRIORITIES, PROJECTS, sameName, STAGES, STATUSES, taskUrl } from '../format.js';
import TaskCard from './TaskCard.jsx';
import TaskForm from './TaskForm.jsx';
import { useTasks } from './useTasks.js';

// Все фильтры лежат в адресе: ссылкой можно поделиться, а после обновления они остаются.
function useFilters() {
  const [params, setParams] = useSearchParams();
  const get = (name) => (name === 'project' && params.get(name) === 'ПМ' ? 'PM' : params.get(name) || '');
  const set = (name, value) => setParams((old) => {
    const next = new URLSearchParams(old);
    if (value) next.set(name, value);
    else next.delete(name);
    return next;
  }, { replace: true });
  return [get, set];
}

function Chip({ selected, onClick, count, status, children }) {
  return (
    <button type="button" className="chip" aria-pressed={selected} onClick={onClick}>
      {status && <span className="dot" data-status={status} />}
      {children}
      {count !== undefined && <span className="chip__count">{count}</span>}
    </button>
  );
}

function Select({ label, value, onChange, options }) {
  return (
    <select className="filter" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
    </select>
  );
}

export default function TaskList() {
  const { me } = useAuth();
  const { tasks, error, reload } = useTasks();
  const [get, set] = useFilters();
  const [creating, setCreating] = useState(false);
  const navigate = useNavigate();
  useEffect(() => { document.title = 'blizu · Задачи'; }, []);

  const all = tasks ?? [];
  const [project, status, stage, category, priority, query] = ['project', 'status', 'stage', 'category', 'priority', 'q'].map(get);
  const mine = Boolean(me) && get('mine') === '1';
  const sort = get('sort') || 'priority';
  const categories = [...new Set(all.map((t) => t.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru'));
  const q = query.trim().toLowerCase();

  // Сначала всё, кроме статуса: от этих задач считаются числа на кнопках статусов.
  const scoped = all.filter((t) => (!project || t.project === project)
    && (!stage || t.stage === stage)
    && (!category || t.category === category)
    && (!priority || t.priority === priority)
    && (!mine || sameName(t.assignee, me.name))
    && (!q || `${t.code} ${t.title} ${t.assignee}`.toLowerCase().includes(q.replace(/^пм-/, 'pm-'))));
  const visible = scoped
    .filter((t) => !status || (status === 'ready' ? isReady(t) : t.status === status))
    .sort(sort === 'due' ? byDue : byPriority);
  const sum = (list) => formatMoney(list.reduce((s, t) => s + t.price, 0));

  return (
    <div className="container page">
      <div className="page__head">
        <div>
          <h1>Задачи</h1>
          <p className="hint">
            В работе и впереди на {sum(scoped.filter((t) => !isClosed(t)))}, к оплате {sum(scoped.filter((t) => t.status === 'done'))}
          </p>
        </div>
        {me && <button type="button" className="btn btn--primary" onClick={() => setCreating(true)}>Новая задача</button>}
      </div>

      <nav className="projects" aria-label="Проекты">
        {[{ value: '', label: 'Все проекты' }, ...PROJECTS].map((p) => (
          <button key={p.value} type="button" className="project-tab" aria-pressed={project === p.value} onClick={() => set('project', p.value)}>
            {p.label}
            <span className="chip__count">{p.value ? all.filter((t) => t.project === p.value).length : all.length}</span>
          </button>
        ))}
      </nav>

      <section className="toolbar" aria-label="Фильтры">
        <input
          className="search" type="search" placeholder="Поиск по ключу, названию или исполнителю" aria-label="Поиск"
          value={query} onChange={(e) => set('q', e.target.value)}
        />
        <Select label="Важность" value={priority} onChange={(v) => set('priority', v)} options={[['', 'Любая важность'], ...PRIORITIES.map((p) => [p.value, p.label])]} />
        <Select label="Этап" value={stage} onChange={(v) => set('stage', v)} options={[['', 'Все этапы'], ...STAGES.map((s) => [s, s])]} />
        <Select label="Категория" value={category} onChange={(v) => set('category', v)} options={[['', 'Все категории'], ...categories.map((c) => [c, c])]} />
        <Select label="Порядок" value={sort} onChange={(v) => set('sort', v === 'due' ? v : '')} options={[['priority', 'По важности'], ['due', 'По сроку']]} />
      </section>

      <div className="chips">
        <Chip selected={!status} onClick={() => set('status', '')} count={scoped.length}>Все</Chip>
        {STATUSES.map((s) => (
          <Chip key={s.value} status={s.value} selected={status === s.value} onClick={() => set('status', s.value)} count={scoped.filter((t) => t.status === s.value).length}>{s.label}</Chip>
        ))}
        <Chip selected={status === 'ready'} onClick={() => set('status', 'ready')} count={scoped.filter(isReady).length}>Можно брать</Chip>
        {me && <Chip selected={mine} onClick={() => set('mine', mine ? '' : '1')}>Мои задачи</Chip>}
      </div>

      {error && <p className="form-error" role="alert">Список не обновился: {error}</p>}
      {!tasks && !error && <p className="loading">Загружаем задачи…</p>}
      {tasks && !visible.length && (
        <div className="empty">
          <p className="empty__title">{all.length ? 'Ничего не нашлось' : 'Задач пока нет'}</p>
          <p className="hint">{all.length ? 'Измените фильтр или поиск.' : 'Создайте первую задачу.'}</p>
        </div>
      )}
      <ul className="tasks">{visible.map((t) => <TaskCard key={t.id} task={t} reload={reload} />)}</ul>

      {creating && (
        <TaskForm
          defaults={{ project: project || 'PM', stage: stage || 'Бэклог', category, priority: priority || 'normal' }}
          onClose={() => setCreating(false)}
          onSaved={(task) => navigate(taskUrl(task.code), { state: { list: location.search } })}
        />
      )}
    </div>
  );
}
