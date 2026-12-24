import { useRef } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth/AuthProvider.jsx';
import { formatNumber } from '../format.js';
import { useImageViewer } from '../ui/ImageViewer.jsx';
import { CloseIcon, FileIcon } from '../ui/icons.jsx';
import { useSubmit } from '../ui/useSubmit.js';

const size = (bytes) => (bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} КБ` : `${formatNumber(bytes / 1024 / 1024)} МБ`);

// Все файлы задачи, в том числе вставленные в описание и чат. У картинок имя не показываем.
export default function Attachments({ task, files, onChange }) {
  const { me } = useAuth();
  const openImage = useImageViewer();
  const picker = useRef(null);
  const upload = useSubmit(async (list) => {
    try {
      for (const file of list) await api.upload(file, task.code);
    } finally {
      onChange(); // часть файлов могла загрузиться до ошибки
    }
  });
  const remove = useSubmit(async (file) => {
    if (!confirm('Удалить файл? Из описания и чата он тоже пропадёт.')) return;
    await api.removeFile(file.id);
    onChange();
  });
  const error = upload.error || remove.error;

  return (
    <section className="panel">
      <header className="panel__head">
        <h2>Вложения</h2>
        {me && <button type="button" className="link-btn" disabled={upload.busy} onClick={() => picker.current.click()}>{upload.busy ? 'Загружаем…' : 'Добавить'}</button>}
        <input ref={picker} type="file" multiple hidden onChange={(e) => { upload.submit([...e.target.files]); e.target.value = ''; }} />
      </header>
      {error && <p className="form-error" role="alert">{error}</p>}
      {!files.length && <p className="hint">Файлов нет</p>}
      <ul className="files">
        {files.map((f) => (
          <li key={f.id} className={f.type.startsWith('image/') ? 'file file--image' : 'file'}>
            {f.type.startsWith('image/')
              ? <button type="button" onClick={() => openImage(f.url)} aria-label="Открыть картинку"><img src={f.url} alt="" loading="lazy" /></button>
              : <a href={f.url} target="_blank" rel="noopener noreferrer"><FileIcon /><span>{f.name}</span><small>{size(f.size)}</small></a>}
            {me && (me.is_admin || me.id === f.user_id) && <button type="button" className="icon-btn icon-btn--small file__remove" title="Удалить файл" aria-label="Удалить файл" onClick={() => remove.submit(f)}><CloseIcon /></button>}
          </li>
        ))}
      </ul>
    </section>
  );
}
