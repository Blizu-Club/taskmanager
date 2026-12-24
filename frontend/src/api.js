// Все запросы к серверу. Ошибка всегда приходит как Error с текстом для пользователя.
let onUnauthorized = () => {};
export const setUnauthorizedHandler = (handler) => { onUnauthorized = handler; };

async function request(path, { method = 'GET', body, file } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: file ? { 'Content-Type': 'application/octet-stream' } : { 'Content-Type': 'application/json' },
      body: file ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
  } catch {
    throw new Error('Нет связи с сервером. Проверьте интернет и повторите');
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  // 401 — сессия закончилась или вход не выполнен: показываем окно входа.
  if (res.status === 401 && path !== '/login') onUnauthorized();
  if (!res.ok) {
    const error = new Error(data.error || (res.status === 413 ? 'Файл слишком большой' : `Ошибка сервера (${res.status})`));
    error.status = res.status;
    throw error;
  }
  return data;
}

const post = (path, body = {}) => request(path, { method: 'POST', body });
const remove = (path) => request(path, { method: 'DELETE' });

export const api = {
  tasks: () => request('/tasks'),
  users: () => request('/users'),
  task: (ref) => request(`/tasks/${encodeURIComponent(ref)}`),
  create: (task) => post('/tasks', task),
  update: (ref, fields) => request(`/tasks/${ref}`, { method: 'PATCH', body: fields }),
  remove: (ref) => remove(`/tasks/${ref}`),
  take: (ref) => post(`/tasks/${ref}/take`),

  events: (ref) => request(`/tasks/${ref}/events`),
  comment: (ref, body) => post(`/tasks/${ref}/comments`, { body }),

  addLink: (ref, link) => post(`/tasks/${ref}/links`, link),
  removeLink: (ref, id) => remove(`/tasks/${ref}/links/${id}`),

  pulls: (ref, refresh) => request(`/tasks/${ref}/pulls${refresh ? '?refresh=1' : ''}`),
  addPull: (ref, url) => post(`/tasks/${ref}/pulls`, { url }),
  removePull: (ref, id) => remove(`/tasks/${ref}/pulls/${id}`),

  files: (ref) => request(`/tasks/${ref}/files`),
  // ref не указан, пока картинка вставлена в ещё не сохранённый текст.
  upload: (file, ref) => {
    if (file.size > 10 * 1024 * 1024) return Promise.reject(new Error('Файл больше 10 МБ'));
    const query = new URLSearchParams({ name: file.name || 'файл', ...(ref ? { task: ref } : {}) });
    return request(`/files?${query}`, { method: 'POST', file });
  },
  removeFile: (id) => remove(`/files/${id}`),

  report: (from, to) => request(`/report?${new URLSearchParams({ from: from.toISOString(), to: to.toISOString() })}`),

  me: () => request('/me'),
  login: (login, password) => post('/login', { login, password }),
  logout: () => post('/logout'),
  changePassword: (current, password) => post('/me/password', { current, password }),
  saveWallet: (current, network, wallet) => post('/me/wallet', { current, network, wallet }),

  wallets: () => request('/wallets'),
  pay: (tasks, amount) => post('/payments', { tasks, amount }),
};
