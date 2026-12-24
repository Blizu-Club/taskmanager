import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { formatSp, PRIORITIES, PROJECTS, STAGES, STATUSES, STORY_POINTS } from '../format.js';
import Modal from '../ui/Modal.jsx';
import RichEditor from '../ui/RichEditor.jsx';
import { useToast } from '../ui/Toast.jsx';
import { useSubmit } from '../ui/useSubmit.js';
import { useTasks } from './useTasks.js';

const toOptions = (list) => list.map((item) => <option key={item.value ?? item} value={item.value ?? item}>{item.label ?? item}</option>);

// Создание (task не передан) и изменение задачи.
export default function TaskForm({ task, defaults = {}, onClose, onSaved }) {
  const values = { status: 'new', priority: 'normal', stage: 'Бэклог', project: 'PM', ...defaults, ...task };
  const editor = useRef(null);
  const dirty = useRef(false);
  const [uploading, setUploading] = useState(false);
  const [users, setUsers] = useState([]);
  const { tasks } = useTasks();
  const toast = useToast();
  useEffect(() => { api.users().then(setUsers).catch(() => {}); }, []); // без подсказок форма тоже работает

  const { submit, busy, error } = useSubmit(async (e) => {
    const form = Object.fromEntries(new FormData(e.target));
    if (!form.title.trim()) throw new Error('Введите название задачи');
    const price = Number((form.price.trim() || '0').replace(',', '.'));
    if (!Number.isFinite(price) || price < 0) throw new Error('Цена должна быть числом не меньше нуля');
    if (uploading) throw new Error('Подождите, файл ещё загружается');
    const data = { ...form, price, description: editor.current.getText() };
    const saved = task ? await api.update(task.code, data) : await api.create(data);
    toast(task ? 'Задача сохранена' : `Создана ${saved.code}`);
    onClose();
    onSaved(saved);
  });

  const names = [...new Set([...users, ...(tasks ?? []).map((t) => t.assignee.trim())])].filter(Boolean);
  const categories = [...new Set((tasks ?? []).map((t) => t.category))].filter(Boolean);
  const touch = () => { dirty.current = true; };

  return (
    <Modal
      title={task ? `Изменить ${task.code}` : 'Новая задача'} className="modal--wide" onClose={onClose}
      keepOpen={() => busy || (dirty.current && !confirm('Закрыть без сохранения? Изменения пропадут.'))}
    >
      <form className="form" onSubmit={submit} onChange={touch}>
        <label className="field"><span>Название</span><input name="title" maxLength={200} defaultValue={values.title} /></label>
        <div className="field">
          <span>Описание</span>
          <RichEditor ref={editor} label="Описание" initialText={values.description} maxLength={10000} placeholder="Что сделать и как проверить. Картинку можно вставить через Ctrl+V" onBusy={setUploading} onInput={touch} />
        </div>
        <div className="form__grid">
          <label className="field"><span>Проект</span><select name="project" defaultValue={values.project}>{toOptions(PROJECTS)}</select></label>
          <label className="field"><span>Статус</span><select name="status" defaultValue={values.status}>{toOptions(STATUSES)}</select></label>
          <label className="field"><span>Исполнитель</span><input name="assignee" list="names" maxLength={100} defaultValue={values.assignee} autoComplete="off" /></label>
          <label className="field"><span>Цена, USDT</span><input name="price" inputMode="decimal" defaultValue={values.price ?? ''} placeholder="0" /></label>
          <label className="field"><span>Важность</span><select name="priority" defaultValue={values.priority}>{toOptions(PRIORITIES)}</select></label>
          <label className="field"><span>Сложность</span>
            <select name="complexity" defaultValue={values.complexity ?? ''}>
              <option value="">Не оценено</option>
              {STORY_POINTS.map((sp) => <option key={sp} value={sp}>{formatSp(sp)}</option>)}
            </select>
          </label>
          <label className="field"><span>Срок</span><input name="due_date" type="date" defaultValue={values.due_date ?? ''} /></label>
          <label className="field"><span>Этап</span><select name="stage" defaultValue={values.stage}>{toOptions(STAGES)}</select></label>
          <label className="field"><span>Категория</span><input name="category" list="categories" maxLength={100} defaultValue={values.category} autoComplete="off" /></label>
          {!task && <label className="field"><span>Ждёт задачи</span><input name="depends_on" placeholder="PM-41, PM-43" autoComplete="off" /></label>}
        </div>
        <datalist id="names">{toOptions(names)}</datalist>
        <datalist id="categories">{toOptions(categories)}</datalist>
        <div className="form__footer">
          {error && <p className="form-error" role="alert">Не сохранено: {error}</p>}
          <div className="modal__actions">
            <button className="btn btn--primary" disabled={busy || uploading}>{uploading ? 'Загружаем файл…' : task ? 'Сохранить' : 'Создать'}</button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
