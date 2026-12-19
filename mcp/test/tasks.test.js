import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardSummary, findTask, hasCode, isOverdue, nextCode, parseRef, taskLine } from '../src/tasks.js';

const task = (over) => ({
  id: 1, code: null, title: 'Task', description: '', project: 'TT', stage: 'Бэклог', category: '',
  status: 'new', priority: 'normal', assignee: '', price: 0, currency: 'USDT', complexity: null,
  due_date: null, dependencies: [], blocks: [], blocked: false, ...over,
});

const tasks = [
  task({ id: 3, code: 'ПМ-41', title: 'ПМ-41 Схема БД', project: 'ПМ' }),
  task({ id: 7, code: 'ПМ-9', title: 'ПМ-9 Вход', project: 'ПМ' }),
  task({ id: 8, code: 'TT-12', title: 'TT-12 Миграции' }),
  task({ id: 9, title: 'Без ключа' }),
];

test('parseRef understands keys, latin PM and ids', () => {
  assert.deepEqual(parseRef('ПМ-41'), { code: 'ПМ-41' });
  assert.deepEqual(parseRef('pm-41'), { code: 'ПМ-41' });
  assert.deepEqual(parseRef('PM 41'), { code: 'ПМ-41' });
  assert.deepEqual(parseRef('#tt-012'), { code: 'TT-12' });
  assert.deepEqual(parseRef('9'), { id: 9 });
  assert.equal(parseRef('drop table'), null);
});

test('findTask finds by key or id', () => {
  assert.equal(findTask(tasks, 'pm-41').id, 3);
  assert.equal(findTask(tasks, '9').title, 'Без ключа');
  assert.equal(findTask(tasks, 'TT-99'), null);
});

test('nextCode takes the largest number, not the count', () => {
  assert.equal(nextCode(tasks, 'ПМ'), 'ПМ-42');
  assert.equal(nextCode(tasks, 'TT'), 'TT-13');
  assert.equal(nextCode(tasks, 'SB'), 'SB-1');
});

test('hasCode spots a key at the start of a title', () => {
  assert.equal(hasCode('TT-7 Fix login'), true);
  assert.equal(hasCode('Fix TT-7'), false);
  assert.equal(hasCode('TT-7x'), false);
});

test('overdue only for open tasks with a past deadline', () => {
  assert.equal(isOverdue(task({ due_date: '2026-12-01T00:00:00.000Z' }), '2026-12-19'), true);
  assert.equal(isOverdue(task({ due_date: '2026-12-01', status: 'done' }), '2026-12-19'), false);
  assert.equal(isOverdue(task({ due_date: '2026-12-19' }), '2026-12-19'), false);
});

test('taskLine shows key once and what blocks the task', () => {
  const line = taskLine(task({
    code: 'ПМ-41', title: 'ПМ-41 Схема БД', price: 40, blocked: true,
    dependencies: [{ code: 'ПМ-9', id: 7, status: 'in_progress' }, { code: 'ПМ-1', id: 2, status: 'done' }],
  }), '2026-12-19');
  assert.match(line, /^ПМ-41 Схема БД · /);
  assert.match(line, /40 USDT/);
  assert.match(line, /blocked by ПМ-9$/);
});

test('boardSummary groups what needs attention', () => {
  const summary = boardSummary([
    task({ id: 1, code: 'TT-1', title: 'TT-1 A', priority: 'critical', status: 'in_progress', assignee: 'Миша' }),
    task({ id: 2, code: 'TT-2', title: 'TT-2 B', due_date: '2026-12-01' }),
    task({ id: 3, code: 'TT-3', title: 'TT-3 C', status: 'done' }),
  ], '2026-12-19', { name: 'Миша' });
  assert.match(summary, /## TT: 3 tasks — new 1, in progress 1, review 0, done 1/);
  assert.match(summary, /Assigned to Миша \(1\):\n- TT-1/);
  assert.match(summary, /Overdue \(1\):\n- TT-2/);
  assert.match(summary, /Free and ready to take \(1\):\n- TT-2/);
  assert.doesNotMatch(summary, /## ПМ/);
});
