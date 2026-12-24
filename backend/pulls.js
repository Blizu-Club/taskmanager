// PR с GitHub в карточке задачи: ссылка, состояние, конфликт и результат тестов.
// Репозитории открытые, поэтому токен не обязателен. Без него GitHub разрешает 60 запросов в час
// с одного адреса, с GITHUB_TOKEN — 5000. Поэтому состояние хранится в базе и обновляется не чаще,
// чем раз в две минуты, когда карточку открывают, и понемногу в фоне.
const { pool } = require('./db');
const { addEvent } = require('./events');

const API = process.env.GITHUB_API || 'https://api.github.com';
const TOKEN = process.env.GITHUB_TOKEN || '';
const FRESH_MS = 2 * 60 * 1000;
const FINAL_FRESH_MS = 60 * 60 * 1000; // влитый PR уже не изменится, закрытый могут открыть снова

class PullError extends Error {}

// https://github.com/owner/repo/pull/12, в конце допускаются /files, ?… и #…
function parsePullUrl(raw) {
  const m = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d{1,9})(?:[/?#].*)?$/i.exec(String(raw || '').trim());
  return m ? { repo: m[1], number: Number(m[2]) } : null;
}

async function github(path) {
  let res;
  try {
    res = await fetch(`${API}${path}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'tasktracker',
        ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
      },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new PullError('GitHub не отвечает');
  }
  if (res.status === 404) throw new PullError('PR не найден или репозиторий закрытый');
  if (res.status === 403 || res.status === 429) throw new PullError('GitHub временно ограничил запросы, попробуйте позже');
  if (!res.ok) throw new PullError(`GitHub ответил ${res.status}`);
  return res.json();
}

// Итог по всем проверкам: одна упала — упали, одна идёт — идут.
function sumChecks(runs, statuses) {
  const results = [
    ...runs.map((r) => (r.status !== 'completed' ? 'pending'
      : ['success', 'neutral', 'skipped'].includes(r.conclusion) ? 'success' : 'failure')),
    ...statuses.map((s) => (s.state === 'error' ? 'failure' : s.state)),
  ];
  if (!results.length) return 'none';
  return results.includes('failure') ? 'failure' : results.includes('pending') ? 'pending' : 'success';
}

async function loadPull(repo, number) {
  const pr = await github(`/repos/${repo}/pulls/${number}`);
  const [runs, combined] = await Promise.all([
    github(`/repos/${repo}/commits/${pr.head.sha}/check-runs?per_page=100`),
    github(`/repos/${repo}/commits/${pr.head.sha}/status`),
  ]);
  return {
    title: pr.title,
    author: pr.user?.login ?? '',
    state: pr.merged ? 'merged' : pr.state === 'closed' ? 'closed' : pr.draft ? 'draft' : 'open',
    // GitHub считает конфликт не сразу: пока не посчитал, mergeable = null.
    conflict: pr.state !== 'open' ? false : pr.mergeable === null ? null : !pr.mergeable,
    checks: sumChecks(runs.check_runs, combined.statuses),
  };
}

async function save(row, data) {
  const { rows } = await pool.query(
    `UPDATE pull_requests SET title = $2, author = $3, state = $4, conflict = $5, checks = $6, checked_at = now()
      WHERE id = $1 RETURNING *`,
    [row.id, data.title, data.author, data.state, data.conflict, data.checks],
  );
  return rows[0];
}

async function refresh(row) {
  const next = await save(row, await loadPull(row.repo, row.number));
  if (next && next.state !== row.state) {
    const { rows: [task] } = await pool.query('SELECT * FROM tasks WHERE id = $1', [row.task_id]);
    await addEvent(pool, task, null, {
      kind: 'changed', field: 'pull_state', old: row.state, new: next.state, body: `${row.repo}#${row.number}`,
    });
  }
  return next ?? row;
}

const isFinal = (row) => row.state === 'merged' || row.state === 'closed';
const publicPull = ({ id, repo, number, title, author, state, conflict, checks, checked_at }, error = null) =>
  ({ id, repo, number, url: `https://github.com/${repo}/pull/${number}`, title, author, state, conflict, checks, checked_at, error });

// Список PR задачи. Устаревшее состояние сначала обновляется. Если GitHub недоступен,
// отдаём последнее известное и причину.
async function listPulls(taskId, { force = false } = {}) {
  const { rows } = await pool.query('SELECT * FROM pull_requests WHERE task_id = $1 ORDER BY id', [taskId]);
  return Promise.all(rows.map(async (row) => {
    const age = Date.now() - new Date(row.checked_at).getTime();
    if (age < (force ? 10_000 : isFinal(row) ? FINAL_FRESH_MS : FRESH_MS)) return publicPull(row);
    try {
      return publicPull(await refresh(row));
    } catch (err) {
      if (!(err instanceof PullError)) throw err;
      return publicPull(row, err.message);
    }
  }));
}

async function addPull(task, user, url) {
  const parsed = parsePullUrl(url);
  if (!parsed) throw new PullError('Нужна ссылка вида https://github.com/владелец/репозиторий/pull/12');
  const data = await loadPull(parsed.repo, parsed.number);
  const { rows } = await pool.query(
    `INSERT INTO pull_requests (task_id, repo, number, title, author, state, conflict, checks)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING RETURNING *`,
    [task.id, parsed.repo, parsed.number, data.title, data.author, data.state, data.conflict, data.checks],
  );
  if (!rows.length) throw new PullError('Этот PR уже прикреплён');
  await addEvent(pool, task, user, { kind: 'changed', field: 'pull', new: `${parsed.repo}#${parsed.number}` });
  return publicPull(rows[0]);
}

async function removePull(task, user, id) {
  const { rows } = await pool.query('DELETE FROM pull_requests WHERE id = $1 AND task_id = $2 RETURNING *', [id, task.id]);
  if (!rows.length) return false;
  await addEvent(pool, task, user, { kind: 'changed', field: 'pull', old: `${rows[0].repo}#${rows[0].number}` });
  return true;
}

// Фон: самые давно не проверенные открытые PR. Без токена не больше трёх за раз (9 запросов),
// чтобы за час не выбрать весь лимит.
async function refreshOpenPulls() {
  const { rows } = await pool.query(
    `SELECT * FROM pull_requests WHERE state IN ('open', 'draft') ORDER BY checked_at LIMIT $1`,
    [TOKEN ? 50 : 3],
  );
  for (const row of rows) {
    try {
      await refresh(row);
    } catch (err) {
      if (!(err instanceof PullError)) throw err;
      return; // GitHub недоступен или исчерпан лимит: попробуем в следующий раз
    }
  }
}

module.exports = { PullError, parsePullUrl, sumChecks, listPulls, addPull, removePull, refreshOpenPulls };
