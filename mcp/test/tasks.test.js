import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardSummary, isOverdue, parseRef, taskDetails, taskLine } from '../src/tasks.js';

const task = (over) => ({
  id: 1, code: 'TT-1', title: 'Task', description: '', project: 'TT', stage: 'Бэклог', category: '',
  status: 'new', priority: 'normal', assignee: '', price: 0, currency: 'USDT', complexity: null,
  due_date: null, dependencies: [], blocks: [], links: [], blocked: false, ...over,
});

test('parseRef understands keys, the old Cyrillic prefix and ids', () => {
  assert.equal(parseRef('PM-41'), 'PM-41');
  assert.equal(parseRef('pm 41'), 'PM-41');
  assert.equal(parseRef('ПМ-41'), 'PM-41');
  assert.equal(parseRef('#tt-012'), 'TT-12');
  assert.equal(parseRef('9'), '9');
  assert.equal(parseRef('drop table'), null);
});

test('overdue only for open tasks with a past deadline', () => {
  assert.equal(isOverdue(task({ due_date: '2026-12-01T00:00:00.000Z' }), '2026-12-19'), true);
  assert.equal(isOverdue(task({ due_date: '2026-12-01', status: 'done' }), '2026-12-19'), false);
  assert.equal(isOverdue(task({ due_date: '2026-12-01', status: 'paid' }), '2026-12-19'), false);
  assert.equal(isOverdue(task({ due_date: '2026-12-19' }), '2026-12-19'), false);
});

test('taskLine shows the key and what blocks the task', () => {
  const line = taskLine(task({
    code: 'PM-41', title: 'Схема БД', price: 40, blocked: true,
    dependencies: [{ code: 'PM-9', id: 7, status: 'in_progress' }, { code: 'PM-1', id: 2, status: 'paid' }],
  }), '2026-12-19');
  assert.match(line, /^PM-41 Схема БД · /);
  assert.match(line, /40 USDT/);
  assert.match(line, /blocked by PM-9$/);
});

test('taskDetails lists links, pull requests and why the task was returned', () => {
  const out = taskDetails(
    task({ links: [{ type: 'duplicates', direction: 'in', task: { code: 'TT-5', title: 'Copy', status: 'new' } }] }),
    [{ kind: 'changed', field: 'status', old_value: 'review', new_value: 'rework', body: 'button is broken', author: 'Миша', created_at: '2026-12-19T10:00:00Z' }],
    [{ url: 'https://github.com/a/b/pull/3', title: 'Fix', state: 'open', conflict: true, checks: 'failure' }],
    '2026-12-19',
  );
  assert.match(out, /- duplicated by TT-5 Copy \(new\)/);
  assert.match(out, /pull\/3 Fix \(open, has conflicts, checks: failure\)/);
  assert.match(out, /status: "review" → "rework" \(button is broken\)/);
});

test('boardSummary groups what needs attention', () => {
  const summary = boardSummary([
    task({ id: 1, code: 'TT-1', title: 'A', priority: 'critical', status: 'in_progress', assignee: 'Миша' }),
    task({ id: 2, code: 'TT-2', title: 'B', due_date: '2026-12-01' }),
    task({ id: 3, code: 'TT-3', title: 'C', status: 'done' }),
  ], '2026-12-19', { name: 'Миша' });
  assert.match(summary, /## TT: 3 tasks — new 1, in progress 1, review 0, rework 0, done 1, paid 0/);
  assert.match(summary, /Assigned to Миша \(1\):\n- TT-1/);
  assert.match(summary, /Overdue \(1\):\n- TT-2/);
  assert.match(summary, /Free and ready to take \(1\):\n- TT-2/);
  assert.doesNotMatch(summary, /## PM/);
});
