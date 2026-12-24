// HTTP client for the tracker's REST API.
// The MCP server never touches the database: every change goes through the same API
// as the web page, so validation, change history and Telegram notifications still work.

const SESSION_COOKIE = 'tt_session';

export class TrackerError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export class TrackerClient {
  constructor({ baseUrl, login, password, fetchImpl = globalThis.fetch }) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.login = login || '';
    this.password = password || '';
    this.fetch = fetchImpl;
    this.cookie = null;
    this.user = null;
  }

  get canWrite() {
    return Boolean(this.login && this.password);
  }

  async request(method, path, { body, auth = false } = {}) {
    if (auth && !this.cookie) await this.signIn();
    let res = await this.send(method, path, body);
    // The session may have expired (30 days) or been closed after a password change:
    // sign in again once and repeat the request.
    if (res.status === 401 && auth) {
      await this.signIn();
      res = await this.send(method, path, body);
    }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new TrackerError(data?.error || `Tracker answered ${res.status}`, res.status);
    if (data === null) throw new TrackerError(`Tracker sent a non-JSON answer for ${path}`, res.status);
    return data;
  }

  send(method, path, body) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.cookie) headers.Cookie = `${SESSION_COOKIE}=${this.cookie}`;
    return this.fetch(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
  }

  async signIn() {
    if (!this.canWrite) {
      throw new TrackerError('This MCP server has no tracker login. Set TRACKER_LOGIN and TRACKER_PASSWORD to change tasks.', 401);
    }
    this.cookie = null;
    const res = await this.send('POST', '/api/login', { login: this.login, password: this.password });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new TrackerError(`Login failed: ${data?.error || res.status}`, res.status);
    const setCookie = res.headers.getSetCookie?.() ?? [res.headers.get('set-cookie') || ''];
    const match = setCookie.join(';').match(new RegExp(`${SESSION_COOKIE}=([^;]+)`));
    if (!match) throw new TrackerError('Login worked, but the tracker sent no session cookie', 500);
    this.cookie = match[1];
    this.user = data.user;
  }

  // Who the server works as. Without a login — nobody, and only reading is possible.
  async me() {
    if (!this.canWrite) return null;
    if (!this.user) await this.signIn();
    return this.user;
  }

  listTasks(filters = {}) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined && value !== null && value !== '') query.set(key, String(value));
    }
    const qs = query.toString();
    return this.request('GET', `/api/tasks${qs ? `?${qs}` : ''}`);
  }

  getTask(id) {
    return this.request('GET', `/api/tasks/${id}`);
  }

  getEvents(id) {
    return this.request('GET', `/api/tasks/${id}/events`);
  }

  getPulls(id) {
    return this.request('GET', `/api/tasks/${id}/pulls`);
  }

  createTask(fields) {
    return this.request('POST', '/api/tasks', { body: fields, auth: true });
  }

  updateTask(id, fields) {
    return this.request('PATCH', `/api/tasks/${id}`, { body: fields, auth: true });
  }

  takeTask(id) {
    return this.request('POST', `/api/tasks/${id}/take`, { body: {}, auth: true });
  }

  addComment(id, text) {
    return this.request('POST', `/api/tasks/${id}/comments`, { body: { body: text }, auth: true });
  }
}
