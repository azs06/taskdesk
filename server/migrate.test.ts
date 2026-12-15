import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// A fresh data folder with two old tasks, set before store.ts loads it.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-migrate-'));
process.env.TASKDESK_DATA = dir;
const old = (id: string) => ({ id, title: id, prompt: 'p', cwd: '/tmp', model: 'm', status: 'input', busy: false, pending: null, sessionId: null, autoTurns: 0, costUsd: 0, createdAt: 1, updatedAt: 1, queue: [], lastMode: 'continue' });
fs.writeFileSync(path.join(dir, 'tasks.json'), JSON.stringify([old('a1'), old('b2')]));
fs.mkdirSync(path.join(dir, 'events'));
fs.writeFileSync(path.join(dir, 'events', 'a1.jsonl'), `${JSON.stringify({ id: 'e1', at: 1, kind: 'user', text: 'hi', by: 'tim', mode: 'continue' })}\n`);
fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ name: 'Sam' }));

import type { ChatEvent } from './store.ts';
const store = await import('./store.ts');
const { runMigrations } = await import('./migrate.ts');
const { reloadPeople, listPeople } = await import('./people.ts');
const listPeopleIds = () => listPeople().map((p) => p.id);

const backups = () => (fs.existsSync(path.join(dir, 'backups')) ? fs.readdirSync(path.join(dir, 'backups')) : []);
const onDisk = () => JSON.parse(fs.readFileSync(path.join(dir, 'tasks.json'), 'utf8')) as { id: string; owner?: string }[];

test('normalizeEvent: an old "tim" message is a person message with the owner', () => {
  const ev = { id: 'x', at: 1, kind: 'user', text: 'hi', by: 'tim', mode: 'wait' } as never as ChatEvent;
  assert.deepEqual(store.normalizeEvent(ev, 'sam'), { ...ev, by: 'person', person: 'sam' });
  assert.deepEqual(store.normalizeEvent(ev), { ...ev, by: 'person' }, 'single-user: no person');
  assert.equal((ev as { by?: string }).by, 'tim', 'the stored event stays as it is');
  const kept = { id: 'y', at: 1, kind: 'user', text: 'go', by: 'orchestrator', mode: 'continue' } as const;
  assert.equal(store.normalizeEvent(kept, 'sam'), kept);
  const typed = { id: 'z', at: 1, kind: 'user', text: 'x', by: 'tim', person: 'kim', mode: 'wait' } as never as ChatEvent;
  assert.equal((store.normalizeEvent(typed, 'sam') as { person?: string }).person, 'kim');
  assert.ok(store.isPersonMessage(store.normalizeEvent(ev)));
  assert.ok(!store.isPersonMessage(kept));
});

test('normalizeEvent: an old Answer card reads as the agent\'s plain text', () => {
  const old = { id: 'q', at: 5, kind: 'answer', question: 'Why did it fail?', answer: 'The key expired.', links: [{ label: 'PR', url: 'https://x/1' }], replyTo: 'm1' };
  assert.deepEqual(store.normalizeEvent(old as never), { id: 'q', at: 5, kind: 'assistant', text: '**Why did it fail?**\n\nThe key expired.\n\n- [PR](https://x/1)' });
});

test('single-user mode: no people.json, nothing changes', async () => {
  const before = fs.readFileSync(path.join(dir, 'tasks.json'), 'utf8');
  const r = await runMigrations();
  assert.equal(r.multiplayer, false);
  assert.equal(fs.readFileSync(path.join(dir, 'tasks.json'), 'utf8'), before);
  assert.deepEqual(backups(), []);
  assert.ok(!fs.existsSync(path.join(dir, 'people')));
  assert.ok(!fs.existsSync(path.join(dir, 'migrations.json')));
  assert.deepEqual(store.getEvents('a1').map((e) => e.kind === 'user' && e.by), ['person']);
});

test('multiplayer: backup once, owners to the first admin, settings copied', async () => {
  const person = (id: string, admin: boolean) => ({ id, name: id, logins: [`${id}@example.com`], linuxUser: `td-${id}`, admin, git: { name: id, email: `${id}@example.com` }, gateway: { port: 1 }, accountOrder: [], allowAgentWake: 'notify' });
  fs.writeFileSync(path.join(dir, 'people.json'), JSON.stringify({ people: [person('kim', false), person('sam', true), person('lee', true)] }));
  reloadPeople();
  assert.deepEqual(listPeopleIds(), ['kim', 'sam', 'lee'], 'the fixture passes the strict parser');

  const r = await runMigrations();
  assert.equal(r.admin, 'sam');
  assert.equal(r.owned, 2);
  assert.equal(r.settings, true);
  assert.equal(backups().length, 1);
  const b = path.join(dir, 'backups', backups()[0]!);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(b, 'tasks.json'), 'utf8')).map((t: { owner?: string }) => t.owner), [undefined, undefined]);
  assert.ok(fs.existsSync(path.join(b, 'events', 'a1.jsonl')));
  assert.deepEqual(onDisk().map((t) => t.owner), ['sam', 'sam']);
  assert.deepEqual(store.listTasks().map((t) => [t.owner, t.updatedAt]), [['sam', 1], ['sam', 1]]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'people', 'sam', 'settings.json'), 'utf8')).name, 'Sam');
  assert.ok(fs.existsSync(path.join(dir, 'settings.json')), 'the original stays');
  const ev = store.getEvents('a1')[0]!;
  assert.ok(ev.kind === 'user' && ev.by === 'person' && ev.person === 'sam');
});

test('idempotent: a second run changes nothing and makes no second backup', async () => {
  const before = fs.readFileSync(path.join(dir, 'tasks.json'), 'utf8');
  const r = await runMigrations();
  assert.deepEqual([r.owned, r.settings, r.backup], [0, false, null]);
  assert.equal(fs.readFileSync(path.join(dir, 'tasks.json'), 'utf8'), before);
  assert.equal(backups().length, 1);
});

test('a task added later without an owner is finished without a new backup', async () => {
  const t = store.createTask({ prompt: 'new', cwd: '/tmp', model: 'm' });
  assert.equal(t.owner, undefined, 'single-user shape unless an owner is given');
  const r = await runMigrations();
  assert.equal(r.owned, 1);
  assert.equal(r.backup, null);
  assert.equal(backups().length, 1);
  assert.equal(store.getTask(t.id)?.owner, 'sam');
});

test('createTask keeps the multiplayer fields it gets', () => {
  const t = store.createTask({ prompt: 'x', cwd: '/tmp', model: 'm', owner: 'kim', createdBy: { kind: 'agent', taskId: 'a1' }, parentTaskId: 'a1', accountPin: null });
  assert.deepEqual([t.owner, t.createdBy, t.parentTaskId, t.accountPin, 'account' in t], ['kim', { kind: 'agent', taskId: 'a1' }, 'a1', null, false]);
});

test("an early version's agent mail and agent note read safely", () => {
  const t = store.createTask({ prompt: 'x', cwd: '/tmp', model: 'm' });
  const file = path.join(process.env.TASKDESK_DATA as string, 'events', `${t.id}.jsonl`);
  const lines = [
    { id: 'm1', at: 1, kind: 'mail', dir: 'in', toTask: t.id, fromTask: 'a1', text: 'hello', delivered: 'queued' },
    { patch: 'm1', fields: { delivered: 'woke' } },
    { id: 'u1', at: 2, kind: 'user', text: 'from a1', by: 'agent', mode: 'wait', fromTask: 'a1', fromOwner: 'kim', hop: 1 },
    { id: 'a1', at: 3, kind: 'assistant', text: 'ok' },
  ];
  fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  const evs = store.getEvents(t.id);
  assert.deepEqual(evs.map((e) => e.id), ['u1', 'a1'], 'the old mail is left out');
  assert.deepEqual(evs[0], { id: 'u1', at: 2, kind: 'user', text: 'from a1', by: 'system', mode: 'wait', icon: 'retry', tone: 'info' }, "the agent's note reads as Taskdesk's, a quiet note");
  assert.deepEqual(store.eventsPage(t.id, { limit: 50 }).events.map((e) => e.id), ['u1', 'a1']);
});
