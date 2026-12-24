import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';

// Список задач. Последний загруженный список помним: при возврате из карточки
// он виден сразу, а свежий подгружается следом.
let cache = null;

export function useTasks() {
  const [tasks, setTasks] = useState(cache);
  const [error, setError] = useState('');
  const reload = useCallback(async () => {
    try {
      cache = await api.tasks();
      setTasks(cache);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }, []);
  usePolling(reload, 60_000);
  return { tasks, error, reload };
}

// Сразу, потом раз в interval мс и при возврате на вкладку. Скрытая вкладка сервер не дёргает.
export function usePolling(work, interval) {
  useEffect(() => {
    const run = () => { if (!document.hidden) work(); };
    work();
    const timer = setInterval(run, interval);
    document.addEventListener('visibilitychange', run);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', run);
    };
  }, [work, interval]);
}
