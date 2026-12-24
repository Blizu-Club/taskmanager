import { eventText, formatDateTime } from '../format.js';
import Markdown from '../ui/Markdown.jsx';

// Все изменения задачи, новые сверху: что было, что стало, кто, когда и на ком задача в этот момент.
export default function History({ events }) {
  return (
    <ol className="history">
      {[...events].reverse().map((e) => (
        <li key={e.id}>
          {e.field === 'status' && <span className="dot" data-status={e.new_value} />}
          <p className="history__text">{eventText(e)}</p>
          <p className="hint">
            {formatDateTime(e.created_at)}, {e.author}
            {e.field === 'status' && `. Исполнитель: ${e.assignee || 'не назначен'}`}
          </p>
          {e.field === 'status' && e.body && <Markdown text={e.body} />}
        </li>
      ))}
    </ol>
  );
}
