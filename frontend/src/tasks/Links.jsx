import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import { isClosed, STATUS_LABEL, taskUrl } from '../format.js';
import { CloseIcon } from '../ui/icons.jsx';
import { useSubmit } from '../ui/useSubmit.js';
import { useTasks } from './useTasks.js';

// Связь видна в обеих задачах, поэтому у направленных связей по два названия.
const KINDS = [
  { value: 'blocks:in', label: 'Ждёт задачу' },
  { value: 'blocks:out', label: 'Блокирует' },
  { value: 'relates:out', label: 'Связана с' },
  { value: 'duplicates:out', label: 'Дублирует' },
  { value: 'duplicates:in', label: 'Дублируется задачей' },
];
const kindOf = (link) => (link.type === 'relates' ? 'relates:out' : `${link.type}:${link.direction}`);

function AddLink({ task, onDone }) {
  const { tasks } = useTasks();
  const { submit, busy, error } = useSubmit(async (e) => {
    const { kind, code } = e.target.elements;
    if (!code.value.trim()) throw new Error('Укажите ключ задачи, например PM-41');
    const [type, direction] = kind.value.split(':');
    await api.addLink(task.code, { type, direction, task: code.value.trim().split(' ')[0] });
    onDone();
  });
  return (
    <form className="inline-form" onSubmit={submit}>
      <select name="kind" aria-label="Вид связи">{KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</select>
      <input name="code" list="task-codes" placeholder="Ключ, например PM-41" aria-label="Ключ задачи" autoComplete="off" autoFocus />
      <datalist id="task-codes">{(tasks ?? []).filter((t) => t.id !== task.id).map((t) => <option key={t.id} value={t.code}>{t.title}</option>)}</datalist>
      <button className="btn btn--primary btn--small" disabled={busy}>Связать</button>
      {error && <p className="form-error" role="alert">{error}</p>}
    </form>
  );
}

export default function Links({ task, onChange }) {
  const { me } = useAuth();
  const [adding, setAdding] = useState(false);
  const { submit: remove, error } = useSubmit(async (id) => {
    await api.removeLink(task.code, id);
    onChange();
  });
  const missing = task.dependencies.filter((d) => !d.id);

  return (
    <section className="panel">
      <header className="panel__head">
        <h2>Связанные задачи</h2>
        {me && <button type="button" className="link-btn" onClick={() => setAdding(!adding)}>{adding ? 'Отмена' : 'Добавить'}</button>}
      </header>
      {adding && <AddLink task={task} onDone={() => { setAdding(false); onChange(); }} />}
      {error && <p className="form-error" role="alert">{error}</p>}
      {!task.links.length && !missing.length && !adding && <p className="hint">Связей нет</p>}
      {KINDS.map((kind) => {
        const links = task.links.filter((l) => kindOf(l) === kind.value);
        const lost = kind.value === 'blocks:in' ? missing : [];
        if (!links.length && !lost.length) return null;
        return (
          <div key={kind.value} className="links">
            <p className="hint">{kind.label}</p>
            <ul>
              {links.map((l) => (
                <li key={l.id} className="link-row">
                  <Link to={taskUrl(l.task.code)} className={isClosed(l.task) ? 'is-closed' : ''}>
                    <span className="dot" data-status={l.task.status} title={STATUS_LABEL[l.task.status]} />
                    <b>{l.task.code}</b><span>{l.task.title}</span>
                  </Link>
                  {me && <button type="button" className="icon-btn icon-btn--small" aria-label={`Убрать связь с ${l.task.code}`} title="Убрать связь" onClick={() => remove(l.id)}><CloseIcon /></button>}
                </li>
              ))}
              {lost.map((d) => <li key={d.code} className="link-row hint">{d.code}, такой задачи в трекере нет</li>)}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
