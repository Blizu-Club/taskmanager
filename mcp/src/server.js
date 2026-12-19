// The MCP tools. The process entry point is index.js; tests import createServer from here.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { TrackerError } from './client.js';
import {
  PRIORITIES, PROJECTS, STAGES, STATUSES, STORY_POINTS,
  boardSummary, findTask, hasCode, nextCode, taskDetails, taskLine,
} from './tasks.js';

export function createServer(client) {
  const server = new McpServer({ name: 'tasktracker', version: '1.0.0' });
  const today = () => new Date().toISOString().slice(0, 10);

  const text = (value) => ({ content: [{ type: 'text', text: value }] });
  const fail = (message) => ({ content: [{ type: 'text', text: message }], isError: true });

  // Every tool returns a readable error instead of crashing the session.
  const safe = (handler) => async (args) => {
    try {
      return await handler(args);
    } catch (err) {
      if (err instanceof TrackerError) return fail(err.message);
      if (err?.name === 'TimeoutError') return fail('The tracker did not answer in 15 seconds. Try again later.');
      return fail(`Could not reach the tracker: ${err.message}`);
    }
  };

  // Keys are short ("ПМ-41"), but the API works with numeric ids: look the key up first.
  async function resolve(ref) {
    const tasks = await client.listTasks();
    const task = findTask(tasks, ref);
    if (!task) throw new TrackerError(`No task "${ref}". Use a key like ПМ-41 or TT-7, or a numeric id. list_tasks shows them.`, 404);
    return { task, tasks };
  }

  const taskRef = z.string().min(1).describe('Task key like "ПМ-41" or "TT-7" (latin "PM-41" works too), or the numeric id');

  const fields = {
    description: z.string().max(5000).optional().describe('What to do and what result is expected. Markdown is fine'),
    project: z.enum(PROJECTS).optional().describe('ПМ — blizu marketplace, SB — SongBooks, TT — the tracker itself'),
    stage: z.enum(STAGES).optional(),
    category: z.string().max(100).optional().describe('Free text, e.g. "Инфраструктура"'),
    priority: z.enum(PRIORITIES).optional(),
    status: z.enum(STATUSES).optional(),
    assignee: z.string().max(100).optional().describe('Person\'s name as it is shown in the tracker. Empty string removes the assignee'),
    price: z.number().min(0).optional().describe('Price in USDT'),
    complexity: z.union([z.literal(null), ...STORY_POINTS.map((n) => z.literal(n))]).optional()
      .describe('Story points: 1, 2, 3, 5, 8 or 13; null means "not estimated"'),
    due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().describe('Deadline YYYY-MM-DD; null removes it'),
    depends_on: z.string().max(500).optional().describe('Keys of tasks this one waits for, e.g. "ПМ-45, ПМ-116"'),
  };

  server.registerTool('board_summary', {
    title: 'What needs attention',
    description: 'Overview of every project: counts by status, overdue tasks, critical tasks, tasks waiting for review, '
      + 'blocked tasks and free tasks that can be taken now. Start here for "what is going on" or "what is burning".',
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, safe(async () => {
    const [tasks, me] = await Promise.all([client.listTasks(), client.me().catch(() => null)]);
    return text(`Today is ${today()}.\n\n${boardSummary(tasks, today(), me)}`);
  }));

  server.registerTool('list_tasks', {
    title: 'List tasks',
    description: 'Tasks sorted the way the board shows them: critical first, then by price. '
      + 'Done tasks are hidden unless include_done is true or status is "done".',
    inputSchema: {
      project: z.enum(PROJECTS).optional(),
      stage: z.enum(STAGES).optional(),
      status: z.enum(STATUSES).optional(),
      priority: z.enum(PRIORITIES).optional(),
      category: z.string().optional(),
      assignee: z.string().optional().describe('Name of the assignee, or "me" for the user this server is logged in as'),
      only_free: z.boolean().optional().describe('Only new tasks with no assignee'),
      only_ready: z.boolean().optional().describe('Only new tasks whose dependencies are all done'),
      search: z.string().optional().describe('Text to look for in the title or description'),
      include_done: z.boolean().optional(),
      limit: z.number().int().min(1).max(200).optional().describe('Default 50'),
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, safe(async (args) => {
    let tasks = await client.listTasks({
      project: args.project,
      stage: args.stage,
      status: args.status,
      priority: args.priority,
      category: args.category,
      free: args.only_free ? 1 : undefined,
      ready: args.only_ready ? 1 : undefined,
    });
    if (!args.include_done && args.status !== 'done') tasks = tasks.filter((t) => t.status !== 'done');
    if (args.assignee) {
      let name = args.assignee.trim();
      if (name.toLowerCase() === 'me') {
        const me = await client.me();
        if (!me) return fail('"me" needs TRACKER_LOGIN: this server is not logged in.');
        name = me.name;
      }
      tasks = tasks.filter((t) => t.assignee.toLowerCase() === name.toLowerCase());
    }
    if (args.search) {
      const q = args.search.toLowerCase();
      tasks = tasks.filter((t) => `${t.title}\n${t.description}`.toLowerCase().includes(q));
    }
    if (!tasks.length) return text('No tasks match these filters.');
    const limit = args.limit ?? 50;
    const lines = tasks.slice(0, limit).map((t) => `- ${taskLine(t, today())}`);
    if (tasks.length > limit) lines.push(`…${tasks.length - limit} more. Narrow the filters or raise the limit.`);
    return text(`${tasks.length} task(s):\n${lines.join('\n')}`);
  }));

  server.registerTool('get_task', {
    title: 'Open a task',
    description: 'Everything about one task: description, dependencies, what waits for it, full change history and comments.',
    inputSchema: { task: taskRef },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, safe(async ({ task: ref }) => {
    const { task } = await resolve(ref);
    const events = await client.getEvents(task.id);
    return text(taskDetails(task, events, today()));
  }));

  server.registerTool('create_task', {
    title: 'Create a task',
    description: 'Creates a task. The key (like "TT-23") is added to the title automatically: the next free number in the project. '
      + 'The team gets a Telegram notification, as when a task is created on the website.',
    inputSchema: {
      title: z.string().min(1).max(180).describe('Short title without the key, e.g. "Export tasks to CSV"'),
      ...fields,
      project: z.enum(PROJECTS).describe('ПМ — blizu marketplace, SB — SongBooks, TT — the tracker itself'),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, safe(async ({ title, ...rest }) => {
    const tasks = await client.listTasks();
    const fullTitle = hasCode(title) ? title.trim() : `${nextCode(tasks, rest.project)} ${title.trim()}`;
    const task = await client.createTask({ ...rest, title: fullTitle });
    return text(`Created:\n${taskLine(task, today())}`);
  }));

  server.registerTool('update_task', {
    title: 'Change a task',
    description: 'Changes only the fields you pass. Each change is written to the task history under the server\'s user. '
      + 'To take a free task for yourself, use take_task instead.',
    inputSchema: {
      task: taskRef,
      title: z.string().min(1).max(200).optional().describe('New full title. Keep the key at the start, e.g. "ПМ-41 New name"'),
      ...fields,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, safe(async ({ task: ref, ...changes }) => {
    const updates = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined));
    if (!Object.keys(updates).length) return fail('Nothing to change: pass at least one field.');
    const { task: before } = await resolve(ref);
    const after = await client.updateTask(before.id, updates);
    const changed = Object.keys(updates)
      .filter((f) => String(before[f] ?? '') !== String(after[f] ?? ''))
      .map((f) => `${f}: "${before[f] ?? ''}" → "${after[f] ?? ''}"`);
    return text(changed.length
      ? `Updated ${after.code ?? `#${after.id}`}:\n${changed.join('\n')}\n\n${taskLine(after, today())}`
      : `Nothing changed: the task already had these values.\n${taskLine(after, today())}`);
  }));

  server.registerTool('take_task', {
    title: 'Take a task',
    description: 'Makes the server\'s user the assignee and moves a new task to in_progress. '
      + 'Fails if someone else already took it, so two people never get the same task.',
    inputSchema: { task: taskRef },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, safe(async ({ task: ref }) => {
    const { task } = await resolve(ref);
    if (task.blocked) {
      const waiting = task.dependencies.filter((d) => d.id && d.status !== 'done').map((d) => `${d.code} (${d.status})`);
      return fail(`${task.code ?? `#${task.id}`} is blocked by ${waiting.join(', ')}. Finish those first or ask the team.`);
    }
    const after = await client.takeTask(task.id);
    return text(`Taken:\n${taskLine(after, today())}`);
  }));

  server.registerTool('comment_task', {
    title: 'Comment on a task',
    description: 'Adds a comment to the task. The team gets it in Telegram.',
    inputSchema: { task: taskRef, text: z.string().min(1).max(2000) },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, safe(async ({ task: ref, text: body }) => {
    const { task } = await resolve(ref);
    await client.addComment(task.id, body);
    return text(`Comment added to ${task.code ?? `#${task.id}`}.`);
  }));

  return server;
}
