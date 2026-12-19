// Records the portfolio video. Every tool call goes to the real MCP server (src/index.js), which
// talks to the real demo tracker; the right half of the video is that tracker in the browser.
// Claude's replies are written in advance from these results, and the recording stops if a
// result does not contain what the reply says.
//
// Usage: node demo/video/record.mjs [chromePath]
// Output: demo/video/recording/demo.mp4 (silent) and timeline.json with the scene times.
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const MCP = fileURLToPath(new URL('../..', import.meta.url));
const OUT = `${HERE}recording`;
const FRAMES = `${OUT}/frames`;
const CHROME = process.argv[2] || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const W = 1920, H = 1080, CDP_PORT = 9343, STAGE_PORT = 9431;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;

// ---- A clean board, so every take looks the same ----
execFileSync(process.execPath, [`${MCP}demo/setup.mjs`, '--reset'], { cwd: MCP, stdio: ['ignore', 'ignore', 'inherit'] });
const env = Object.fromEntries(readFileSync(`${MCP}demo/.env`, 'utf8').split(/\r?\n/)
  .filter((l) => l.includes('=')).map((l) => l.split(/=(.*)/s).slice(0, 2)));
const TRACKER = `http://127.0.0.1:${env.DEMO_PORT || 8095}`;
const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

// ---- MCP client: the same server Claude Desktop starts ----
const mcp = new Client({ name: 'video', version: '1.0.0' });
await mcp.connect(new StdioClientTransport({
  command: process.execPath,
  args: [`${MCP}src/index.js`],
  env: { PATH: process.env.PATH, TRACKER_URL: TRACKER, TRACKER_LOGIN: 'mike', TRACKER_PASSWORD: env.DEMO_PASSWORD },
}));
async function callTool(name, args) {
  const res = await mcp.callTool({ name, arguments: args });
  return { text: res.content.map((c) => c.text).join('\n'), isError: Boolean(res.isError) };
}
function expect(result, ...parts) {
  for (const p of parts) if (!result.text.includes(p)) throw new Error(`Result does not contain "${p}":\n${result.text}`);
}

// The browser logs in like a person would, so the tracker shows Mike's view.
const login = await fetch(`${TRACKER}/api/login`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: J({ login: 'mike', password: env.DEMO_PASSWORD }),
});
if (!login.ok) throw new Error(`Demo login failed: ${login.status}`);
const session = login.headers.getSetCookie().find((c) => c.startsWith('tt_session=')).split(';')[0].split('=')[1];

// ---- The stage page, served from 127.0.0.1 so the tracker iframe gets the login cookie ----
const stageHtml = readFileSync(`${HERE}stage.html`);
const http = createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(stageHtml); });
await new Promise((r) => http.listen(STAGE_PORT, '127.0.0.1', r));

// ---- Chrome ----
rmSync(OUT, { recursive: true, force: true });
mkdirSync(FRAMES, { recursive: true });
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${OUT}/chrome-profile`,
  '--hide-scrollbars', '--no-first-run', `--window-size=${W},${H}`, 'about:blank',
]);
let targets;
for (let i = 0; i < 40 && !targets; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json`)).json(); } catch { await sleep(250); }
}
const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let seq = 0;
const pending = new Map();
const frames = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
  if (m.method === 'Page.screencastFrame') {
    const { data, metadata, sessionId } = m.params;
    const file = `${FRAMES}/${String(frames.length).padStart(5, '0')}.jpg`;
    writeFileSync(file, Buffer.from(data, 'base64'));
    frames.push({ file, t: metadata.timestamp });
    send('Page.screencastFrameAck', { sessionId });
  }
});
function send(method, params = {}) {
  return new Promise((r) => { const id = ++seq; pending.set(id, r); ws.send(J({ id, method, params })); });
}
async function js(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(`${r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text} in: ${expr}`);
  return r.result?.result?.value;
}

await send('Page.enable');
await send('Network.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
await send('Network.setCookie', { name: 'tt_session', value: session, url: TRACKER, httpOnly: true, sameSite: 'Lax' });
await send('Page.navigate', { url: `http://127.0.0.1:${STAGE_PORT}/` });
await sleep(800);
await js(`studio.tracker(${J(TRACKER)})`);
await sleep(1500); // fonts and the task list

// ---- Script ----
const timeline = [];
const t0 = Date.now() / 1000;
const mark = (text) => timeline.push({ abs: Date.now() / 1000, text });
let toolId = 0;
async function tool(name, args, preview = (r) => r.text) {
  const id = `t${++toolId}`;
  await js(`studio.tool(${J(id)}, ${J(name)}, ${J(args)})`);
  await sleep(450);
  const result = await callTool(name, args);
  await js(`studio.done(${J(id)}, ${J(preview(result))}, ${result.isError})`);
  await sleep(700);
  return result;
}

await send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: W, maxHeight: H, everyNthFrame: 1 });

mark('intro');
await js(`studio.full(${J(`<div class="count">Node.js · Model Context Protocol · REST API · PostgreSQL</div>
  <h1>Claude runs the team's task board from a chat</h1>
  <p>An MCP server for a task tracker I built. Claude reads the board, opens tasks, takes them and leaves comments through the same API as the website.</p>
  <div class="flow"><span>Claude</span><b>→</b><span>MCP server</span><b>→</b><span>Tracker REST API</span><b>→</b><span>PostgreSQL</span></div>`)})`);
await sleep(4600);
await js('studio.hideFull()');
await sleep(700);

// 1. What's burning
mark('summary');
await js(`studio.now("12 tasks on the board")`);
await js(`studio.ask("What's burning on the board?")`);
const summary = await tool('board_summary', {}, (r) => {
  // The headings of the real answer and the task keys under each one.
  const out = [];
  let head = null;
  for (const line of r.text.split('\n')) {
    if (line.startsWith('## ')) out.push(line.slice(3));
    else if (/\(\d+\):$/.test(line)) { head = { title: line.slice(0, -1), keys: [] }; out.push(head); }
    else if (head && line.startsWith('- ')) head.keys.push(line.slice(2).split(' ')[0]);
  }
  return out.map((h) => (typeof h === 'string' ? h : `${h.title}: ${h.keys.join(', ')}`)).join('\n');
});
expect(summary,
  'Overdue (2):', '- TT-3 Login with Google', 'OVERDUE since ' + day(-1),
  '- TT-9 Fix: duplicate tasks on double click', 'assignee Mike', 'OVERDUE since ' + day(-2),
  'Blocked (3):', 'TT-8 Team invites by link', 'due ' + day(8), 'blocked by TT-3, TT-8',
  'Free and ready to take (4):\n- TT-5 Export tasks to CSV');
await js(`studio.say(${J(`Two tasks are overdue.

**TT-3 Login with Google** is Anna's and waits for review; the deadline was yesterday. It also blocks TT-7, TT-8 and TT-11, and TT-8 Team invites is critical, due in 8 days. Reviewing TT-3 is the most useful thing today.

**TT-9 Fix: duplicate tasks on double click** is yours and 2 days late.

Free to take now: **TT-5 Export tasks to CSV** (high), then TT-12, TT-6 and TT-10.`)})`);
await sleep(5200);

// 2. A blocked task can't be taken
mark('blocked');
await js('studio.clear()');
await js(`studio.ask("Can I take TT-7?")`);
const refused = await tool('take_task', { task: 'TT-7' });
if (!refused.isError) throw new Error('TT-7 was expected to be refused');
expect(refused, 'TT-7 is blocked by TT-3 (review)');
await Promise.all([js(`studio.tracker(${J(TRACKER)}, "#TT-7")`), js(`studio.now("TT-7 in the tracker: blocked by TT-3")`)]);
await js(`studio.say(${J(`No. **TT-7 Dashboard with weekly stats** is blocked by TT-3 Login with Google, which is still in review. It becomes free once TT-3 is done.`)})`);
await sleep(4600);

// 3. Take a free task and comment
mark('take');
await js('studio.clear()');
await js(`studio.now("")`);
await js(`studio.ask("Then take TT-5 and comment that I start tomorrow.")`);
const taken = await tool('take_task', { task: 'TT-5' });
expect(taken, 'Taken:', 'TT-5 Export tasks to CSV', 'in_progress', 'assignee Mike');
const commented = await tool('comment_task', { task: 'TT-5', text: 'Starting tomorrow.' });
expect(commented, 'Comment added to TT-5.');
await js(`studio.say(${J(`Done. **TT-5 Export tasks to CSV** is yours now and in progress, and the comment "Starting tomorrow." is in the task history. Both changes are recorded under your name.`)})`);
await sleep(600);
await Promise.all([js(`studio.tracker(${J(TRACKER)}, "#TT-5")`), js(`studio.now("TT-5 after reload: Mike, in progress, the comment")`)]);
await sleep(6200);

// Outro
mark('outro');
await js(`studio.full(${J(`<div class="count">Built by Mikhail K.</div>
  <h1>MCP server for a team task tracker</h1>
  <p>7 tools with input schemas. Blocked tasks can't be taken, there is no delete tool, and every change lands in the task history under a real user. Unit tests and an end-to-end test over stdio.</p>
  <div class="flow"><span>Node.js</span><span>MCP SDK</span><span>REST API</span><span>PostgreSQL</span><span>Docker</span></div>`)})`);
await sleep(4800);

const tEnd = Date.now() / 1000;
await send('Page.stopScreencast');
await sleep(300);
ws.close();
chrome.kill();
http.close();
await mcp.close();

// ---- Frames → mp4. Chrome sends a frame only when something changes, so each frame lasts until the next ----
const list = frames.map((f, i) => `file '${f.file.replace(/\\/g, '/')}'\nduration ${Math.max(0.001, (frames[i + 1]?.t ?? tEnd) - f.t).toFixed(3)}`);
list.push(`file '${frames.at(-1).file.replace(/\\/g, '/')}'`);
writeFileSync(`${OUT}/frames.txt`, list.join('\n'));
const v0 = frames[0].t;
writeFileSync(`${OUT}/timeline.json`, J(timeline.map((c) => ({ at: +(c.abs - v0).toFixed(2), text: c.text })), null, 2));
execFileSync('ffmpeg', [
  '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', `${OUT}/frames.txt`,
  '-vf', 'fps=30,format=yuv420p', '-c:v', 'libx264', '-crf', '18', '-preset', 'medium', '-movflags', '+faststart',
  `${OUT}/demo.mp4`,
], { stdio: 'inherit' });
rmSync(`${OUT}/chrome-profile`, { recursive: true, force: true });
console.log(`frames: ${frames.length}, ${(tEnd - t0).toFixed(1)} s -> ${OUT}/demo.mp4`);
