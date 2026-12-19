// Starts the demo tracker and fills it with a small product team's board.
//
//   node demo/setup.mjs           start (or restart) and seed if the board is empty
//   node demo/setup.mjs --reset   delete the demo data and start from scratch
//   node demo/setup.mjs --down    stop the demo and delete its data
//
// Passwords for the demo users are generated once and kept in demo/.env (not committed).
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { TrackerClient } from '../src/client.js';

const dir = fileURLToPath(new URL('.', import.meta.url));
const envFile = `${dir}.env`;
const compose = (...args) => execFileSync('docker', ['compose', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });

function readEnv() {
  if (!existsSync(envFile)) return {};
  return Object.fromEntries(readFileSync(envFile, 'utf8').split(/\r?\n/).filter((l) => l.includes('=')).map((l) => l.split(/=(.*)/s).slice(0, 2)));
}
function writeEnv(env) {
  writeFileSync(envFile, `${Object.entries(env).map(([k, v]) => `${k}=${v}`).join('\n')}\n`);
}

const args = process.argv.slice(2);
if (args.includes('--down') || args.includes('--reset')) {
  compose('down', '-v');
  // Mike's password stays, so a Claude Desktop config made for the demo keeps working.
  // Anna and Tom get new ones: their accounts are created again on the empty database.
  if (existsSync(envFile)) {
    const { DEMO_PASSWORD, DEMO_PORT } = readEnv();
    writeEnv({ DEMO_PASSWORD: DEMO_PASSWORD || randomBytes(12).toString('base64url'), DEMO_PORT: DEMO_PORT || '8095' });
  }
  if (args.includes('--down')) {
    console.log('Demo stopped, its data deleted.');
    process.exit(0);
  }
}

const env = readEnv();
if (!env.DEMO_PASSWORD) {
  env.DEMO_PASSWORD = randomBytes(12).toString('base64url');
  env.DEMO_PORT ||= '8095';
  writeEnv(env);
}
const url = `http://127.0.0.1:${env.DEMO_PORT}`;

console.log('Building and starting the demo tracker…');
compose('up', '-d', '--build', '--quiet-pull');

for (let i = 0; ; i++) {
  try {
    const res = await fetch(`${url}/api/health`);
    if (res.ok) break;
  } catch { /* not up yet */ }
  if (i > 60) throw new Error(`The demo tracker did not start on ${url}. See: docker compose -f demo/docker-compose.yml logs backend`);
  await new Promise((r) => setTimeout(r, 1000));
}

// Teammates. users.js prints a random password once: keep it in .env.
for (const [login, name] of [['anna', 'Anna'], ['tom', 'Tom']]) {
  const key = `${login.toUpperCase()}_PASSWORD`;
  if (env[key]) continue;
  const out = compose('exec', '-T', 'backend', 'node', 'users.js', 'add', login, name);
  env[key] = out.match(/Пароль: (\S+)/)[1];
  writeEnv(env);
}

const as = (login, password) => new TrackerClient({ baseUrl: url, login, password });
const mike = as('mike', env.DEMO_PASSWORD);
const anna = as('anna', env.ANNA_PASSWORD);
const tom = as('tom', env.TOM_PASSWORD);

if ((await mike.listTasks()).length) {
  console.log(`The board already has tasks, nothing to seed. Open ${url}`);
  printClaudeConfig();
  process.exit(0);
}

// Deadlines relative to today, so the board looks the same whenever the video is recorded.
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

// [title, fields, who takes it, final status]
const board = [
  ['Set up CI pipeline', { category: 'Infrastructure', priority: 'high', price: 30, complexity: 3 }, mike, 'done'],
  ['Database schema for comments', { category: 'Backend', priority: 'high', price: 25, complexity: 3 }, anna, 'done'],
  ['Login with Google', { category: 'Backend', priority: 'critical', price: 40, complexity: 5, due_date: day(-1) }, anna, 'review'],
  ['Email notifications', { category: 'Backend', priority: 'high', price: 25, complexity: 3, due_date: day(4), depends_on: 'TT-2' }, tom, 'in_progress'],
  ['Export tasks to CSV', { category: 'Backend', priority: 'high', price: 25, complexity: 3, depends_on: 'TT-2',
    description: 'A button above the list that downloads the visible tasks as CSV.\n\n- Same filters as the list\n- UTF-8 with BOM, so Excel opens it correctly' }],
  ['Mobile layout for the task card', { category: 'Frontend', priority: 'normal', price: 15, complexity: 2 }],
  ['Dashboard with weekly stats', { category: 'Frontend', priority: 'normal', price: 40, complexity: 5, depends_on: 'TT-3', stage: 'Этап 2' }],
  ['Team invites by link', { category: 'Backend', priority: 'critical', price: 25, complexity: 3, due_date: day(8), depends_on: 'TT-3' }],
  ['Fix: duplicate tasks on double click', { category: 'Frontend', priority: 'critical', price: 10, complexity: 1, due_date: day(-2) }, mike, 'in_progress'],
  ['Dark theme polish', { category: 'Frontend', priority: 'low', price: 10, complexity: 1, stage: 'Бэклог' }],
  ['Public API tokens', { category: 'Backend', priority: 'normal', price: 40, complexity: 8, depends_on: 'TT-3, TT-8', stage: 'Этап 2' }],
  ['Onboarding checklist', { category: 'Frontend', priority: 'normal', price: 15, complexity: 2 }],
];

for (const [i, [title, fields, owner, status]] of board.entries()) {
  const task = await mike.createTask({ project: 'TT', stage: 'Пилот 0.9', ...fields, title: `TT-${i + 1} ${title}` });
  if (owner) {
    await owner.takeTask(task.id);
    if (status !== 'in_progress') await owner.updateTask(task.id, { status });
  }
}

const byCode = Object.fromEntries((await mike.listTasks()).map((t) => [t.code, t.id]));
await anna.addComment(byCode['TT-3'], 'Ready for review: Google login works on staging, tested with two accounts.');
await tom.addComment(byCode['TT-4'], 'Templates are done. Waiting for SMTP credentials from the client.');
await mike.addComment(byCode['TT-9'], 'Reproduced: two clicks within 300 ms create two tasks. Adding a lock on the button and a unique check on the server.');

console.log(`Demo is ready: ${url}
Log in on the page as mike; the password is DEMO_PASSWORD in demo/.env.`);
printClaudeConfig();

// What to put into Claude Desktop's config to talk to the demo. Demo passwords only.
function printClaudeConfig() {
  const entry = fileURLToPath(new URL('../src/index.js', import.meta.url));
  const config = {
    mcpServers: {
      'tasktracker-demo': {
        command: 'node',
        args: [entry],
        env: { TRACKER_URL: url, TRACKER_LOGIN: 'mike', TRACKER_PASSWORD: env.DEMO_PASSWORD },
      },
    },
  };
  console.log(`\nClaude Desktop → Settings → Developer → Edit Config:\n${JSON.stringify(config, null, 2)}`);
}
