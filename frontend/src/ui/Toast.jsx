import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

const ToastContext = createContext(() => {});
export const useToast = () => useContext(ToastContext);

// Короткое сообщение внизу экрана: «Сохранено», «Ссылка скопирована».
// popover держит его поверх открытых окон, иначе <dialog> его закроет.
export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null);
  const ref = useRef(null);
  const show = useCallback((text, isError = false) => setToast({ text, isError }), []);

  useEffect(() => {
    if (!toast) return undefined;
    ref.current.hidePopover?.();
    ref.current.showPopover?.();
    const timer = setTimeout(() => setToast(null), toast.isError ? 6000 : 2500);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast && <div ref={ref} popover="manual" className={`toast ${toast.isError ? 'is-error' : ''}`} role="status">{toast.text}</div>}
    </ToastContext.Provider>
  );
}
