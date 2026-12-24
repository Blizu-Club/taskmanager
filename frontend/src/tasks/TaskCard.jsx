import { Link, useLocation } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import { toPlain } from '../markdown.js';
import { formatMoney, formatSp, isClosed, STATUS_LABEL, taskUrl } from '../format.js';
import StatusSelect from '../ui/StatusSelect.jsx';
import { useToast } from '../ui/Toast.jsx';
import Badges from './Badges.jsx';

export default function TaskCard({ task, reload }) {
  const { me } = useAuth();
  const toast = useToast();
  const { search } = useLocation();
  const waiting = isClosed(task) ? [] : task.dependencies.filter((d) => d.id && !isClosed(d));

  const run = async (work, message) => {
    try {
      await work();
      toast(message);
    } catch (err) {
      toast(`${task.code}: ${err.message}`, true);
    }
    reload(); // смена статуса могла разблокировать другие задачи
  };

  return (
    <li className="task" data-status={task.status}>
      <div className="task__main">
        <div className="task__head">
          <span className="task__code">{task.code}</span>
          <Badges task={task} />
        </div>
        {/* Ссылка растянута на всю карточку, поэтому работает и «открыть в новой вкладке». */}
        <h2 className="task__title"><Link to={taskUrl(task.code)} state={{ list: search }}>{task.title}</Link></h2>
        {task.category && <p className="task__category">{task.category}</p>}
        <p className="task__desc">{toPlain(task.description).slice(0, 300)}</p>
        {waiting.length > 0 && <p className="task__deps is-blocked">Ждёт: {waiting.map((d) => d.code).join(', ')}</p>}
      </div>
      <div className="task__meta">
        <div className="task__field">
          <span className="task__label">Исполнитель</span>
          {task.assignee || !me || isClosed(task)
            ? <span className={`task__assignee ${task.assignee ? '' : 'is-empty'}`} title={task.assignee}>{task.assignee || 'Не назначен'}</span>
            : <button type="button" className="btn btn--small take-btn" onClick={() => run(() => api.take(task.code), `Задача ${task.code} ваша`)}>Взять</button>}
        </div>
        <div className="task__field">
          <span className="task__label">Цена</span>
          <span className="task__price">{formatMoney(task.price, task.currency)}</span>
        </div>
        <div className="task__field">
          <span className="task__label">Сложность</span>
          <span className={`task__sp ${task.complexity == null ? 'is-empty' : ''}`}>{formatSp(task.complexity)}</span>
        </div>
        <div className="task__field">
          <span className="task__label">Статус</span>
          <StatusSelect value={task.status} disabled={!me} onChange={(status) => run(() => api.update(task.code, { status }), `${task.code}: ${STATUS_LABEL[status]}`)} />
        </div>
      </div>
    </li>
  );
}
