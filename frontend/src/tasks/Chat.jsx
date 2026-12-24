import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import { eventText, formatDay, formatTime, STATUSES, STATUS_LABEL } from '../format.js';
import Markdown from '../ui/Markdown.jsx';
import RichEditor from '../ui/RichEditor.jsx';
import { useSubmit } from '../ui/useSubmit.js';

function Message({ event, mine }) {
  return (
    <li className={`message ${mine ? 'is-mine' : ''}`}>
      <p className="message__meta"><b>{event.author}</b> {formatTime(event.created_at)}</p>
      {event.field === 'status' && <p className="message__status"><span className="dot" data-status={event.new_value} />{STATUS_LABEL[event.new_value]}</p>}
      <Markdown text={event.body} />
    </li>
  );
}

// В чате видны сообщения, смены статуса и судьба PR: этого хватает, чтобы понять ход работы.
const inChat = (e) => e.kind === 'comment' || e.field === 'status' || e.field === 'pull_state';

export default function Chat({ task, events, reload }) {
  const { me, openLogin } = useAuth();
  const list = useRef(null);
  const editor = useRef(null);
  const [status, setStatus] = useState('');
  const [uploading, setUploading] = useState(false);
  const items = events.filter(inChat);

  // К последнему сообщению прокручиваем, если человек и так был внизу: чтению старых не мешаем.
  const atBottom = useRef(true);
  const scrollDown = () => { if (atBottom.current && list.current) list.current.scrollTop = list.current.scrollHeight; };
  useEffect(scrollDown, [items.length]);

  const { submit, busy, error } = useSubmit(async () => {
    const body = editor.current.getText();
    if (uploading) throw new Error('файл ещё загружается');
    if (!body && !status) {
      editor.current.focus();
      throw new Error('напишите текст или выберите новый статус');
    }
    if (status) await api.update(task.code, { status, comment: body });
    else await api.comment(task.code, body);
    editor.current.clear();
    setStatus('');
    atBottom.current = true;
    await reload();
  });

  let lastDay = '';
  return (
    <>
      {/* Картинки догружаются позже текста и сдвигают список, поэтому прокручиваем ещё раз. */}
      <ul
        className="chat" ref={list} onLoadCapture={scrollDown}
        onScroll={(e) => { atBottom.current = e.target.scrollHeight - e.target.scrollTop - e.target.clientHeight < 60; }}
      >
        {!items.length && <li className="hint">Сообщений пока нет</li>}
        {items.map((event) => {
          const day = formatDay(new Date(event.created_at));
          const newDay = day !== lastDay;
          lastDay = day;
          return [
            newDay && <li key={day} className="chat__day">{day}</li>,
            event.kind === 'comment' || event.body && event.field === 'status'
              ? <Message key={event.id} event={event} mine={me?.name === event.author} />
              : <li key={event.id} className="chat__note">{event.author}: {eventText(event).replace('Статус: ', '')}, {formatTime(event.created_at)}</li>,
          ];
        })}
      </ul>
      {me ? (
        <form className="composer" onSubmit={submit}>
          <RichEditor ref={editor} label="Сообщение" placeholder="Сообщение. Картинку можно вставить через Ctrl+V" onSubmit={submit} onBusy={setUploading}>
            <select className="composer__status" aria-label="Сменить статус вместе с сообщением" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Статус не менять</option>
              {STATUSES.filter((s) => s.value !== task.status).map((s) => <option key={s.value} value={s.value}>→ {s.label}</option>)}
            </select>
            <button className="btn btn--primary btn--small" disabled={busy || uploading} title="Ctrl+Enter">Отправить</button>
          </RichEditor>
          {error && <p className="form-error" role="alert">Не отправлено: {error}</p>}
        </form>
      ) : <p className="hint">Чтобы написать, <button type="button" className="link-btn" onClick={openLogin}>войдите</button></p>}
    </>
  );
}
