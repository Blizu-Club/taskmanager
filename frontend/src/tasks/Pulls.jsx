import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import { formatDateTime, PULL_CHECKS, PULL_STATE } from '../format.js';
import { CloseIcon, RefreshIcon } from '../ui/icons.jsx';
import { useSubmit } from '../ui/useSubmit.js';

function Pull({ pull, onRemove }) {
  const active = pull.state === 'open' || pull.state === 'draft';
  return (
    <li className="pull">
      <div className="pull__main">
        <a href={pull.url} target="_blank" rel="noopener noreferrer"><b>{pull.repo}#{pull.number}</b> {pull.title}</a>
        <p className="pull__marks">
          <span className="mark" data-mark={pull.state}>{PULL_STATE[pull.state]}</span>
          {active && pull.conflict && <span className="mark" data-mark="failure">Конфликт</span>}
          <span className="mark" data-mark={pull.checks}>{PULL_CHECKS[pull.checks]}</span>
        </p>
        <p className="hint">Проверено {formatDateTime(pull.checked_at)}{pull.error && `. Сейчас обновить не удалось: ${pull.error}`}</p>
      </div>
      {onRemove && <button type="button" className="icon-btn icon-btn--small" title="Открепить" aria-label={`Открепить PR ${pull.number}`} onClick={() => onRemove(pull.id)}><CloseIcon /></button>}
    </li>
  );
}

export default function Pulls({ task, onChange }) {
  const { me } = useAuth();
  const [pulls, setPulls] = useState(null);
  const [adding, setAdding] = useState(false);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async (refresh) => {
    try {
      setPulls(await api.pulls(task.code, refresh));
      setLoadError('');
    } catch (err) {
      setLoadError(err.message);
    }
  }, [task.code]);
  // Сервер сам спрашивает GitHub не чаще раза в две минуты.
  useEffect(() => {
    load();
    const timer = setInterval(() => { if (!document.hidden) load(); }, 120_000);
    return () => clearInterval(timer);
  }, [load]);

  const refresh = useSubmit(async () => { await load(true); onChange(); });
  const add = useSubmit(async (e) => {
    await api.addPull(task.code, e.target.elements.url.value);
    setAdding(false);
    await load();
    onChange();
  });
  const remove = useSubmit(async (id) => {
    await api.removePull(task.code, id);
    await load();
    onChange();
  });
  const error = loadError || remove.error;

  return (
    <section className="panel">
      <header className="panel__head">
        <h2>Pull request</h2>
        {me && pulls?.length > 0 && <button type="button" className="icon-btn icon-btn--small" title="Обновить состояние" aria-label="Обновить состояние" disabled={refresh.busy} onClick={refresh.submit}><RefreshIcon /></button>}
        {me && <button type="button" className="link-btn" onClick={() => setAdding(!adding)}>{adding ? 'Отмена' : 'Прикрепить'}</button>}
      </header>
      {adding && (
        <form className="inline-form" onSubmit={add.submit}>
          <input name="url" placeholder="https://github.com/владелец/репозиторий/pull/12" aria-label="Ссылка на PR" autoComplete="off" autoFocus />
          <button className="btn btn--primary btn--small" disabled={add.busy}>{add.busy ? 'Проверяем…' : 'Прикрепить'}</button>
          {add.error && <p className="form-error" role="alert">{add.error}</p>}
        </form>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      {pulls?.length === 0 && !adding && <p className="hint">PR не прикреплены</p>}
      <ul className="pulls">{pulls?.map((p) => <Pull key={p.id} pull={p} onRemove={me && remove.submit} />)}</ul>
    </section>
  );
}
