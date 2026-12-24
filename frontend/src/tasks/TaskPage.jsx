import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import { formatDateTime, formatDay, formatMoney, formatSp, isClosed, parseDay, PROJECTS, STATUS_LABEL, taskUrl } from '../format.js';
import { BackIcon, EditIcon, LinkIcon, TrashIcon } from '../ui/icons.jsx';
import Markdown from '../ui/Markdown.jsx';
import StatusSelect from '../ui/StatusSelect.jsx';
import { useToast } from '../ui/Toast.jsx';
import Attachments from './Attachments.jsx';
import Badges from './Badges.jsx';
import Chat from './Chat.jsx';
import History from './History.jsx';
import Links from './Links.jsx';
import Pulls from './Pulls.jsx';
import TaskForm from './TaskForm.jsx';
import { usePolling } from './useTasks.js';

// Задача вместе с историей и файлами. Раз в 15 секунд обновляется: новые сообщения видны без перезагрузки.
function useTask(ref) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const reload = useCallback(async () => {
    try {
      const [task, events, files] = await Promise.all([api.task(ref), api.events(ref), api.files(ref)]);
      setData({ task, events, files });
      setError(null);
    } catch (err) {
      setError(err);
    }
  }, [ref]);
  usePolling(reload, 15_000);
  return { data, error, reload };
}

function Fields({ task }) {
  const rows = [
    ['Исполнитель', task.assignee || 'Не назначен'],
    ['Цена', formatMoney(task.price, task.currency)],
    ['Сложность', formatSp(task.complexity)],
    ['Срок', task.due_date ? formatDay(parseDay(task.due_date)) : '—'],
    ['Проект', PROJECTS.find((p) => p.value === task.project)?.label ?? task.project],
    ['Категория', task.category || '—'],
    ['Создана', formatDateTime(task.created_at)],
    ['Изменена', formatDateTime(task.updated_at)],
  ];
  return <dl className="fields">{rows.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>;
}

function TaskView({ data, reload }) {
  const { task, events, files } = data;
  const { me } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const { state } = useLocation();
  const [editing, setEditing] = useState(false);
  const [tab, setTab] = useState('chat');
  const listUrl = `/${state?.list ?? ''}`;
  const messages = events.filter((e) => e.kind === 'comment' || (e.field === 'status' && e.body)).length;

  const run = async (work, message) => {
    try {
      await work();
      toast(message);
      await reload();
    } catch (err) {
      toast(err.message, true);
    }
  };
  const copyLink = async () => {
    const url = `${location.origin}${taskUrl(task.code)}`;
    try {
      await navigator.clipboard.writeText(url);
      toast('Ссылка скопирована');
    } catch {
      prompt('Скопируйте ссылку на задачу', url); // буфер обмена недоступен, например без HTTPS
    }
  };
  const removeTask = async () => {
    if (!confirm(`Удалить ${task.code} «${task.title}» вместе с чатом и историей? Вернуть будет нельзя.`)) return;
    try {
      await api.remove(task.code);
      toast(`${task.code} удалена`);
      navigate(listUrl);
    } catch (err) {
      toast(err.message, true);
    }
  };

  return (
    <div className="container ticket">
      <header className="ticket__head">
        <Link className="back" to={listUrl}><BackIcon />К списку</Link>
        <div className="ticket__badges"><span className="task__code">{task.code}</span><Badges task={task} /></div>
        <h1>{task.title}</h1>
        <div className="ticket__actions">
          {me && !task.assignee && !isClosed(task) && <button type="button" className="btn btn--primary btn--small" onClick={() => run(() => api.take(task.code), 'Задача ваша')}>Взять задачу</button>}
          {me && <button type="button" className="btn btn--ghost btn--small" onClick={() => setEditing(true)}><EditIcon />Изменить</button>}
          <button type="button" className="btn btn--ghost btn--small" onClick={copyLink}><LinkIcon />Скопировать ссылку</button>
          {me?.is_admin && !isClosed(task) && <button type="button" className="icon-btn icon-btn--danger" title="Удалить задачу" aria-label="Удалить задачу" onClick={removeTask}><TrashIcon /></button>}
        </div>
      </header>

      <aside className="ticket__side">
        <div className="panel">
          <div className="panel__status">
            <span className="hint">Статус</span>
            <StatusSelect value={task.status} disabled={!me} onChange={(status) => run(() => api.update(task.code, { status }), `Статус: ${STATUS_LABEL[status]}`)} />
          </div>
          <Fields task={task} />
        </div>
        <section className="panel talk">
          <div className="tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'chat'} onClick={() => setTab('chat')}>Чат <span className="chip__count">{messages}</span></button>
            <button type="button" role="tab" aria-selected={tab === 'history'} onClick={() => setTab('history')}>История <span className="chip__count">{events.length}</span></button>
          </div>
          {/* Чат не убираем со страницы, иначе при переходе в историю пропадёт набранный текст. */}
          <div className="talk__tab" hidden={tab !== 'chat'}><Chat task={task} events={events} reload={reload} /></div>
          {tab === 'history' && <div className="talk__tab"><History events={events} /></div>}
        </section>
      </aside>

      <div className="ticket__main">
        <section className="panel">
          <h2>Описание</h2>
          {task.description ? <Markdown text={task.description} /> : <p className="hint">Описания нет</p>}
        </section>
        <Pulls task={task} onChange={reload} />
        <Links task={task} onChange={reload} />
        <Attachments task={task} files={files} onChange={reload} />
      </div>

      {editing && <TaskForm task={task} onClose={() => setEditing(false)} onSaved={reload} />}
    </div>
  );
}

export default function TaskPage() {
  const { ref } = useParams();
  const { data, error, reload } = useTask(ref);
  const navigate = useNavigate();
  const { state, hash } = useLocation();
  const code = data?.task.code;

  useEffect(() => {
    if (!code) return;
    document.title = `${code} ${data.task.title} · blizu`;
    // Открыли по номеру, русскому или старому ключу: в адрес ставим нынешний.
    if (ref !== code.toLowerCase()) navigate(`${taskUrl(code)}${hash}`, { replace: true, state });
  }, [code, data?.task.title]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error?.status === 404) {
    return <div className="container page"><div className="empty"><p className="empty__title">Задачи {ref.toUpperCase()} нет</p><Link to="/">К списку задач</Link></div></div>;
  }
  if (!data) return <div className="container page"><p className={error ? 'form-error' : 'loading'}>{error ? error.message : 'Загружаем задачу…'}</p></div>;
  return (
    <>
      {error && <p className="container form-error" role="alert">Задача не обновилась: {error.message}</p>}
      <TaskView data={data} reload={reload} />
    </>
  );
}
