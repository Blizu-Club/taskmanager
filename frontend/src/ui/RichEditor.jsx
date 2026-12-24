import { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { api } from '../api.js';
import { fileMarkdown, readNode, splitText } from './editorText.js';
import { ClipIcon } from './icons.jsx';

const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const partHtml = ({ md, url, name, image }) => (image
  ? `<img src="${escape(url)}" data-md="${escape(md)}" alt="">`
  : `<span class="editor__file" contenteditable="false" data-md="${escape(md)}">${escape(name)}</span>`);
const toHtml = (text) => splitText(text)
  .map((part) => (part.md ? partHtml(part) : escape(part.text).replace(/\n/g, '<br>'))).join('');

// Поле текста с картинками внутри. Одно и то же для описания задачи и для чата.
// Картинку можно вставить из буфера (Ctrl+V), перетащить или выбрать кнопкой.
// Снаружи доступны ref.current.getText(), clear() и focus().
export default function RichEditor({ ref, initialText = '', placeholder, label, maxLength = 5000, onSubmit, onBusy, onInput, children }) {
  const box = useRef(null);
  const picker = useRef(null);
  const [uploads, setUploads] = useState(0);
  const [error, setError] = useState('');
  const [empty, setEmpty] = useState(!initialText);

  // Содержимым управляет браузер, React его после первого показа не перерисовывает.
  useEffect(() => { box.current.innerHTML = toHtml(initialText); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onBusy?.(uploads > 0); }, [uploads]); // eslint-disable-line react-hooks/exhaustive-deps

  const changed = () => {
    const text = readNode(box.current);
    setEmpty(!text && !box.current.querySelector('[data-upload]'));
    setError(text.length > maxLength ? `Текст длиннее ${maxLength} символов: сейчас ${text.length}` : '');
    onInput?.();
  };

  useImperativeHandle(ref, () => ({
    getText: () => readNode(box.current),
    clear: () => { box.current.innerHTML = ''; setEmpty(true); setError(''); },
    focus: () => box.current.focus(),
  }));

  // Вставка в место курсора. Если курсор не в поле, вставляем в конец.
  const insertHtml = (html) => {
    const selection = getSelection();
    if (!selection.rangeCount || !box.current.contains(selection.anchorNode)) {
      box.current.focus();
      selection.selectAllChildren(box.current);
      selection.collapseToEnd();
    }
    document.execCommand('insertHTML', false, html);
  };

  const addFiles = async (files) => {
    setError('');
    await Promise.all([...files].map(async (file) => {
      const id = crypto.randomUUID?.() ?? String(Math.random());
      insertHtml(`<span class="editor__upload" contenteditable="false" data-upload="${id}">Загружаем…</span>&nbsp;`);
      setUploads((n) => n + 1);
      let html = '';
      try {
        const saved = await api.upload(file);
        html = partHtml(splitText(fileMarkdown(saved))[0]);
      } catch (err) {
        setError(`Файл не загружен: ${err.message}`);
      } finally {
        const mark = box.current?.querySelector(`[data-upload="${id}"]`);
        if (mark) mark.outerHTML = html;
        setUploads((n) => n - 1);
        if (box.current) setEmpty(!readNode(box.current) && !box.current.querySelector('[data-upload]'));
      }
    }));
    onInput?.();
  };

  const onPaste = (e) => {
    e.preventDefault();
    // Текст, скопированный из Word или Excel, приходит вместе с картинкой: тогда берём текст.
    const text = e.clipboardData.getData('text/plain');
    const files = [...e.clipboardData.files];
    if (files.length && !text) addFiles(files);
    else document.execCommand('insertHTML', false, escape(text.replace(/\r\n?/g, '\n')).replace(/\n/g, '<br>'));
  };

  const wrap = (mark) => {
    const selected = getSelection().toString();
    if (selected) document.execCommand('insertText', false, `${mark}${selected}${mark}`);
  };

  const onKeyDown = (e) => {
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (ctrl) onSubmit?.();
      else document.execCommand('insertLineBreak');
    } else if (ctrl && e.code === 'KeyB') {
      e.preventDefault();
      wrap('**');
    } else if (ctrl && e.code === 'KeyI') {
      e.preventDefault();
      wrap('*');
    } else if (ctrl && e.code === 'KeyU') {
      e.preventDefault(); // подчёркивания в разметке нет
    }
  };

  return (
    <div className="editor">
      <div
        ref={box} className="editor__text" contentEditable suppressContentEditableWarning
        role="textbox" aria-multiline="true" aria-label={label} data-placeholder={placeholder} data-empty={empty}
        onInput={changed} onPaste={onPaste} onKeyDown={onKeyDown}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          addFiles(e.dataTransfer.files);
        }}
      />
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="editor__bar">
        <button type="button" className="icon-btn" title="Картинка или файл до 10 МБ" aria-label="Прикрепить файл" onClick={() => picker.current.click()}><ClipIcon /></button>
        <input ref={picker} type="file" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
        {children}
      </div>
    </div>
  );
}
