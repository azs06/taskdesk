import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatEvent } from "./store.ts";

const store = await import('./store.ts');
const { syncSubStep } = await import('./runner.ts');
const { slimEvents } = await import('./mobile.ts');

test("a subagent's state goes onto the step that started it; progress at most every few seconds", () => {
  const t = store.createTask({ prompt: 'x', cwd: '/tmp', model: 'm' });
  const step = store.addEvent(t.id, { kind: 'tool', name: 'Agent', summary: 'Check', input: JSON.stringify({ description: 'Check the docs' }) });
  const steps = new Map([['toolu_1', step.id]]);
  const a = { id: 'sa1', description: 'Check the docs', status: 'running' as const, startedAt: 1000, toolUseId: 'toolu_1' };
  syncSubStep(t.id, a, steps);
  const read = () => store.getEvents(t.id).find((e) => e.id === step.id) as Extract<ChatEvent, { kind: 'tool' }>;
  assert.deepEqual(read().sub, { status: 'running', startedAt: 1000 });
  syncSubStep(t.id, { ...a, toolUses: 4 }, steps, true);
  assert.equal(read().sub?.toolUses, undefined, 'progress right after the start waits');
  syncSubStep(t.id, { ...a, status: 'completed', toolUses: 9, endedAt: 5000, summary: 'Found it.' }, steps, false);
  assert.deepEqual(read().sub, { status: 'completed', toolUses: 9, summary: 'Found it.', startedAt: 1000, endedAt: 5000 }, 'the end always goes through');
  // Without its call, or a call of another run: nothing.
  syncSubStep(t.id, { ...a, toolUseId: undefined, status: 'failed' }, steps);
  syncSubStep(t.id, { ...a, toolUseId: 'toolu_x', status: 'failed' }, steps);
  assert.equal(read().sub?.status, 'completed');
  // The phones get it, and a running subagent's step reads as running.
  const slim = slimEvents(store.getEvents(t.id)).find((e) => e.id === step.id) as { sub?: { status: string } };
  assert.equal(slim.sub?.status, 'completed');
});
