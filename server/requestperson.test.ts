import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOCAL_CTX, byAgent } from './ctx.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'td-requestperson-'));
process.env.TASKDESK_DATA = data;
process.on('exit', () => fs.rmSync(data, { recursive: true, force: true }));
const { personOf } = await import('./requestperson.ts');
const { PEOPLE_FILE, reloadPeople } = await import('./people.ts');

test('single-user storage keeps the same owner for local requests and tasks', () => {
  assert.equal(personOf(LOCAL_CTX), '');
  const task = { ...LOCAL_CTX, via: 'task' };
  assert.equal(personOf(task), '');
  assert.equal(byAgent(task), true);
});

test('shared routes resolve only the matching person or their own agent', () => {
  fs.writeFileSync(PEOPLE_FILE, JSON.stringify({ people: [] }));
  reloadPeople();
  for (const kind of ['person', 'agent'] as const) {
    const actor = { kind, person: 'a', taskId: 'task' };
    assert.equal(personOf({ person: 'a', actor }), 'a');
    assert.equal(personOf({ person: 'b', actor }), null);
    assert.equal(personOf({ person: null, actor }), null);
  }
  assert.equal(personOf({ person: 'a', actor: { kind: 'system' } }), null);
});
