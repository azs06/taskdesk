import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyPlan, planHead, planOf, showPlan, STALE_AFTER, STALE_AFTER_MESSAGE, stepText, type PlanEvent } from './plan.ts';

const tool = (name: string, input: unknown, result?: string, hidden?: string): PlanEvent => ({ kind: 'tool', name, input: JSON.stringify(input), ...(result ? { result } : {}), ...(hidden ? { hidden } : {}) });
const create = (subject: string, n?: number, activeForm?: string) => tool('TaskCreate', { subject, description: 'x', ...(activeForm ? { activeForm } : {}) }, n ? `Task #${n} created successfully: ${subject}` : undefined);
const update = (taskId: string, status: string) => tool('TaskUpdate', { taskId, status }, `Updated task #${taskId} status`);

test('TaskCreate and TaskUpdate build the list as Claude Code numbers it', () => {
  const plan = planOf([create('Write calc.py', 1, 'Writing calc.py'), create('Write README', 2), create('Add .gitignore', 3), update('1', 'in_progress'), update('1', 'completed'), update('2', 'in_progress')]);
  assert.deepEqual(plan?.map((p) => [p.id, p.status]), [['1', 'completed'], ['2', 'in_progress'], ['3', 'pending']]);
  assert.equal(stepText(plan![0]), 'Write calc.py');
  assert.deepEqual(planHead(plan!), { done: 1, of: 3, current: plan![1], index: 1 });
});

test('a TaskCreate whose result has not come yet takes the next number', () => {
  const plan = planOf([create('A'), create('B'), update('2', 'completed')]);
  assert.deepEqual(plan?.map((p) => [p.id, p.status]), [['2', 'completed'], ['1', 'pending']]);
});

test('steps show in the order the agent works on them, also when it skips ahead', () => {
  const plan = planOf([create('A', 1), create('B', 2), create('C', 3), create('D', 4), update('4', 'in_progress'), update('4', 'completed'), update('2', 'in_progress'), update('2', 'completed'), update('1', 'in_progress')]);
  assert.deepEqual(plan?.map((p) => [p.content, p.status]), [['D', 'completed'], ['B', 'completed'], ['A', 'in_progress'], ['C', 'pending']]);
  assert.deepEqual(planHead(plan!), { done: 2, of: 4, current: plan![2], index: 2 });
});

test('steps added and done while one runs sit above it: the list reads as progress', () => {
  const plan = planOf([create('A', 1), create('B', 2), create('Ship', 3), update('1', 'completed'), update('2', 'completed'), update('3', 'in_progress'), create('D', 4), create('E', 5), create('F', 6), update('4', 'in_progress'), update('4', 'completed'), update('5', 'completed')]);
  assert.deepEqual(plan?.map((p) => [p.content, p.status]), [['A', 'completed'], ['B', 'completed'], ['D', 'completed'], ['E', 'completed'], ['Ship', 'in_progress'], ['F', 'pending']]);
  assert.deepEqual(planHead(plan!), { done: 4, of: 6, current: plan![4], index: 4 });
});

test('ids after a deleted step stay right', () => {
  const plan = planOf([create('A', 1), create('B', 2), update('1', 'deleted'), create('C'), update('3', 'in_progress')]);
  assert.deepEqual(plan?.map((p) => [p.id, p.content, p.status]), [['3', 'C', 'in_progress'], ['2', 'B', 'pending']]);
});

test('a new session (#1 again) or a finished list starts a new list', () => {
  assert.deepEqual(planOf([create('A', 1), create('B', 2), update('1', 'in_progress'), create('New', 1)])?.map((p) => p.content), ['New']);
  assert.deepEqual(planOf([create('A', 1), create('B', 2), update('1', 'completed'), update('2', 'completed'), create('C', 3), create('D', 4)])?.map((p) => p.content), ['C', 'D']);
});

test('rewound (hidden) events do not count', () => {
  const plan = planOf([create('A', 1), create('B', 2), tool('TaskUpdate', { taskId: '1', status: 'completed' }, undefined, 'rewound')]);
  assert.equal(plan?.[0].status, 'pending');
});

test('TodoWrite replaces the list', () => {
  const plan = planOf([create('Old', 1), tool('TodoWrite', { todos: [{ content: 'Read', status: 'completed' }, { content: 'Build', activeForm: 'Building', status: 'in_progress' }] })]);
  assert.deepEqual(plan?.map((p) => [p.content, p.status]), [['Read', 'completed'], ['Build', 'in_progress']]);
  assert.equal(stepText(plan![1]), 'Building');
});

test('steps show from two on; other tools and bad input change nothing', () => {
  assert.equal(showPlan(planOf([create('Only', 1)])), false);
  assert.equal(showPlan(planOf([create('A', 1), create('B', 2)])), true);
  const p = planOf([create('A', 1)]);
  assert.equal(applyPlan(p, { kind: 'tool', name: 'Bash', input: '{}' }), p);
  assert.equal(applyPlan(p, { kind: 'tool', name: 'TaskUpdate', input: 'not json' }), p);
  assert.equal(planOf([]), null);
});

test('a list with nothing open has no current step', () => {
  const plan = planOf([create('A', 1), create('B', 2), update('1', 'completed'), update('2', 'completed')])!;
  assert.deepEqual(planHead(plan), { done: 2, of: 2, current: null, index: -1 });
});

// The cases the phone apps run too (ios PlanTests.swift, android PlanRulesTest.kt): events as the phone listener sends
// them (server/mobile.ts slimEvents: a step-list tool's input as `args`).
type Case = { name: string; events: (PlanEvent & { args?: string })[]; plan: { id: string; content: string; status: string; text: string }[] | null; show: boolean; head: { done: number; of: number; index: number } | null };
test('every case of plan.cases.json', async () => {
  const { readFileSync } = await import('node:fs');
  const { cases } = JSON.parse(readFileSync(new URL('./plan.cases.json', import.meta.url), 'utf8')) as { cases: Case[] };
  assert.ok(cases.length >= 10);
  for (const c of cases) {
    const plan = planOf(c.events.map((e) => ({ ...e, input: e.args })));
    assert.deepEqual(plan?.map((p) => ({ id: p.id, content: p.content, status: p.status, text: stepText(p) })) ?? null, c.plan, c.name);
    assert.equal(showPlan(plan), c.show, c.name);
    const h = plan ? planHead(plan) : null;
    assert.deepEqual(h ? { done: h.done, of: h.of, index: h.index } : null, c.head, c.name);
  }
});

const person = (text = 'next'): PlanEvent => ({ kind: 'user', by: 'person', input: text });
const work = (n: number) => Array.from({ length: n }, () => tool('Bash', { command: 'ls' }));

test('a done card closes the list: open steps count as done, the next TaskCreate starts a new list', () => {
  const evs = [create('A', 1), create('B', 2), update('1', 'in_progress'), { kind: 'done' }];
  assert.deepEqual(planOf(evs)?.map((p) => p.status), ['completed', 'completed']);
  assert.equal(planHead(planOf(evs)!).current, null);
  assert.deepEqual(planOf([...evs, create('C', 3), create('D', 4)])?.map((p) => p.content), ['C', 'D']);
  // a rewound done card closes nothing
  assert.equal(planOf([...evs.slice(0, 3), { kind: 'done', hidden: 'rewound' }, create('C', 3)])?.length, 3);
});

test('a list the agent stopped following is not shown, until it updates it again', () => {
  const base = [create('A', 1), create('B', 2), update('1', 'in_progress')];
  // other work after the person's next message
  assert.equal(planOf([...base, person(), ...work(STALE_AFTER_MESSAGE - 1)])?.length, 2);
  assert.equal(planOf([...base, person(), ...work(STALE_AFTER_MESSAGE)]), null);
  assert.equal(planOf([...base, person(), ...work(STALE_AFTER_MESSAGE)], { stale: true })?.length, 2);
  // a long stretch of work without one update
  assert.equal(planOf([...base, ...work(STALE_AFTER - 1)])?.length, 2);
  assert.equal(planOf([...base, ...work(STALE_AFTER)]), null);
  // the next update brings it back
  assert.equal(planOf([...base, ...work(STALE_AFTER), update('1', 'completed')])?.[0].status, 'completed');
  // a finished list never goes stale (the panel shows "all done")
  assert.equal(planOf([create('A', 1), create('B', 2), update('1', 'completed'), update('2', 'completed'), person(), ...work(80)])?.length, 2);
});

test('the current step is the newest one started', () => {
  const plan = planOf([create('A', 1), create('B', 2), create('C', 3), update('1', 'in_progress'), update('2', 'in_progress')])!;
  assert.equal(planHead(plan).current?.content, 'B');
});
