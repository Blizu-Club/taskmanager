// End-to-end: starts the real MCP server over stdio and talks to a real tracker.
// Runs only when TRACKER_E2E=1 and TRACKER_URL / TRACKER_LOGIN / TRACKER_PASSWORD point
// to a disposable tracker: it creates tasks there.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const enabled = process.env.TRACKER_E2E === '1';
const entry = fileURLToPath(new URL('../src/index.js', import.meta.url));

async function connect(env) {
  const client = new Client({ name: 'e2e', version: '1.0.0' });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [entry],
    env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env },
  }));
  return client;
}

let client;
const call = async (name, args = {}) => {
  const res = await client.callTool({ name, arguments: args });
  return { text: res.content.map((c) => c.text).join('\n'), isError: Boolean(res.isError) };
};

before(async () => {
  if (!enabled) return;
  client = await connect({
    TRACKER_URL: process.env.TRACKER_URL,
    TRACKER_LOGIN: process.env.TRACKER_LOGIN,
    TRACKER_PASSWORD: process.env.TRACKER_PASSWORD,
  });
});
after(() => client?.close());

test('all tools are listed with read-only hints', { skip: !enabled }, async () => {
  const { tools } = await client.listTools();
  const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
  assert.deepEqual(Object.keys(byName).sort(),
    ['board_summary', 'comment_task', 'create_task', 'get_task', 'list_tasks', 'take_task', 'update_task']);
  assert.equal(byName.list_tasks.annotations.readOnlyHint, true);
  assert.equal(byName.update_task.annotations.readOnlyHint, false);
});

test('a task goes from creation to review', { skip: !enabled }, async () => {
  const a = await call('create_task', { project: 'TT', title: 'Export tasks to CSV', priority: 'high', price: 40 });
  assert.equal(a.isError, false, a.text);
  const key = a.text.match(/(TT-\d+)/)[1];
  const num = Number(key.slice(3));

  const b = await call('create_task', { project: 'TT', title: 'Import from CSV', depends_on: key });
  assert.match(b.text, new RegExp(`TT-${num + 1} Import from CSV`));

  // The second task waits for the first one: taking it is refused.
  const blocked = await call('take_task', { task: `TT-${num + 1}` });
  assert.equal(blocked.isError, true);
  assert.match(blocked.text, new RegExp(`blocked by ${key} \\(new\\)`));

  const taken = await call('take_task', { task: key.toLowerCase() });
  assert.match(taken.text, /in_progress · high · assignee Миша/);

  const upd = await call('update_task', { task: key, status: 'review', due_date: '2026-01-15' });
  assert.match(upd.text, /status: "in_progress" → "review"/);
  assert.match(upd.text, /OVERDUE since 2026-01-15/);

  const back = await call('update_task', { task: key, status: 'rework', comment: 'Header row is missing' });
  assert.match(back.text, /status: "review" → "rework"/);
  await call('update_task', { task: key, status: 'review' });

  const same = await call('update_task', { task: key, status: 'review' });
  assert.match(same.text, /Nothing changed/);

  await call('comment_task', { task: key, text: 'Ready, please check the header row.' });

  const details = await call('get_task', { task: key });
  assert.match(details.text, /Waiting for this task:\n- TT-\d+ Import from CSV \(new\)/);
  assert.match(details.text, /Миша: status: "in_progress" → "review"/);
  assert.match(details.text, /Миша: commented: Ready, please check the header row\./);

  assert.match(details.text, /"review" → "rework" \(Header row is missing\)/);

  const mine = await call('list_tasks', { assignee: 'me' });
  assert.match(mine.text, new RegExp(`^1 task\\(s\\):\\n- ${key} `));

  const summary = await call('board_summary');
  assert.match(summary.text, /Waiting for review \(1\):/);
  assert.match(summary.text, /Overdue \(1\):/);
  assert.match(summary.text, /Blocked \(1\):/);
});

test('mistakes come back as readable errors', { skip: !enabled }, async () => {
  const missing = await call('get_task', { task: 'TT-9999' });
  assert.equal(missing.isError, true);
  assert.match(missing.text, /No task "TT-9999"/);

  const bad = await call('update_task', { task: 'TT-1' });
  assert.match(bad.text, /Nothing to change/);

  // Out-of-range values are stopped by the schema before the tracker sees them.
  const invalid = await call('update_task', { task: 'TT-1', complexity: 4 });
  assert.equal(invalid.isError, true);
});

test('without a login the server only reads', { skip: !enabled }, async () => {
  const guest = await connect({ TRACKER_URL: process.env.TRACKER_URL });
  try {
    const list = await guest.callTool({ name: 'list_tasks', arguments: {} });
    assert.equal(Boolean(list.isError), false);
    const create = await guest.callTool({ name: 'create_task', arguments: { project: 'TT', title: 'x' } });
    assert.equal(create.isError, true);
    assert.match(create.content[0].text, /no tracker login/);
  } finally {
    await guest.close();
  }
});
