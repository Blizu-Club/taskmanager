import { dueInfo, PRIORITY_LABEL } from '../format.js';

export default function Badges({ task }) {
  const due = dueInfo(task);
  return (
    <>
      <span className="task__priority" data-priority={task.priority}>{PRIORITY_LABEL[task.priority]}</span>
      <span className="task__stage" data-stage={task.stage}>{task.stage}</span>
      {task.blocked && <span className="task__blocked">Заблокирована</span>}
      {due && <span className="task__due" data-state={due.state}>{due.text}</span>}
    </>
  );
}
