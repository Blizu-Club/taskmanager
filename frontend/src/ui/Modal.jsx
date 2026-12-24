import { useEffect, useRef } from 'react';
import { CloseIcon } from './icons.jsx';

// Окно поверх страницы. Закрывается крестиком, Esc и кликом мимо.
// keepOpen — функция: вернула true, значит закрывать нельзя (есть несохранённый текст).
export default function Modal({ title, className = '', onClose, keepOpen, children }) {
  const ref = useRef(null);
  const pressedOutside = useRef(false);
  const tryClose = () => { if (!keepOpen?.()) onClose(); };

  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    dialog.querySelector('input:not([hidden])')?.focus(); // иначе фокус получит крестик
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className={`modal ${className}`}
      aria-label={title}
      onCancel={(e) => {
        if (e.target !== ref.current) return; // окно выбора файла внутри тоже присылает cancel
        e.preventDefault();
        tryClose();
      }}
      // Клик считается «мимо», только если и нажали мимо: выделение текста с выходом за край окно не закроет.
      onMouseDown={(e) => { pressedOutside.current = e.target === ref.current; }}
      onClick={(e) => { if (e.target === ref.current && pressedOutside.current) tryClose(); }}
    >
      <div className="modal__body">
        <header className="modal__head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={tryClose} aria-label="Закрыть"><CloseIcon /></button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
