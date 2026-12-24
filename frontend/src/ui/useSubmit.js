import { useState } from 'react';

// Отправка формы: пока идёт запрос, busy = true; ошибка показывается рядом с кнопкой.
export function useSubmit(work) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e) => {
    e?.preventDefault?.();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await work(e);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return { submit, busy, error, setError };
}
