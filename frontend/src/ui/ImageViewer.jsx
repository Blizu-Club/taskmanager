import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { CloseIcon } from './icons.jsx';

const ViewerContext = createContext(() => {});
export const useImageViewer = () => useContext(ViewerContext);

function Viewer({ url, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} className="viewer" aria-label="Картинка" onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={onClose}>
      <button type="button" className="viewer__close" aria-label="Закрыть картинку"><CloseIcon /></button>
      <img src={url} alt="" />
      <a href={url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>Открыть в новой вкладке</a>
    </dialog>
  );
}

// Картинка на весь экран. Клик, Esc или крестик возвращают туда же, откуда её открыли.
export function ImageViewerProvider({ children }) {
  const [url, setUrl] = useState(null);
  return (
    <ViewerContext.Provider value={setUrl}>
      {children}
      {url && <Viewer url={url} onClose={() => setUrl(null)} />}
    </ViewerContext.Provider>
  );
}
