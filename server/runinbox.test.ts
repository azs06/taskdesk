// The session inbox of a turn (runner.ts `Inbox`): what a detach (the service restarts, the session goes on under the
// relay) keeps as "Claude Code has it" and what goes back to the task's queue. A real case: Claude Code answered
// `initialize` only after 7 minutes; the SDK had taken the person's five messages from the inbox and held them in its
// own memory; the deploy's detach counted them as given, the next service restored them as unread and never sent them,
// and Send now then marked them as read. Nothing reached the agent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-runinbox-'));
process.env.TASKDESK_DATA = dir;
process.env.HOME = dir;
const { Inbox, lostRestored } = await import('./runner.ts');

/** What the SDK does with the inbox: it takes the next message (and may hold it before it writes it). */
async function take(inbox: InstanceType<typeof Inbox>): Promise<string> {
  const r = await inbox[Symbol.asyncIterator]().next();
  return (r.value as { uuid: string }).uuid;
}

test('a detach takes out every message Claude Code never got, in order, also the ones the SDK held', async () => {
  const inbox = new Inbox();
  const written = new Set<string>();
  // An earlier service gave Claude Code this one (a reattach restored it): it stays unread for the session.
  inbox.restore('old', { text: 'zero', evIds: ['e0'] });
  inbox.push('one', ['e1'], false);
  const u1 = await take(inbox);
  inbox.push('two', ['e2']);
  const u2 = await take(inbox);
  inbox.push('three', ['e3']);
  const u3 = await take(inbox);
  inbox.push('four', ['e4']); // not taken by the SDK yet
  written.add(u2); // only "two" really went out (say Claude Code answered initialize in between)
  assert.equal(inbox.heldBySdk(u1, { gaveUser: (u) => written.has(u) }), true);
  assert.equal(inbox.heldBySdk(u2, { gaveUser: (u) => written.has(u) }), false);
  assert.equal(inbox.heldBySdk('old', { gaveUser: (u) => written.has(u) }), false);
  assert.equal(inbox.heldBySdk(u1, undefined), false, 'without the relay nothing is known: as before');
  const back = inbox.takeNotGiven((u) => written.has(u));
  assert.deepEqual(back.map((p) => p.text), ['one', 'three', 'four']);
  assert.deepEqual([...inbox.unread.keys()].sort(), ['old', u2].sort());
  assert.ok(!inbox.unread.has(u3));
  // Nothing is left for the SDK to take: the next service sends them, from the queue.
  inbox.close();
  assert.equal((await inbox[Symbol.asyncIterator]().next()).done, true);
});

test('a detach where Claude Code never answered initialize gives every message back (none lost)', async () => {
  const inbox = new Inbox();
  inbox.push('first prompt', ['p'], false);
  await take(inbox);
  for (const t of ['a', 'b', 'c', 'd']) {
    inbox.push(t, [t]);
    await take(inbox);
  }
  const back = inbox.takeNotGiven(() => false);
  assert.deepEqual(back.map((p) => p.text), ['first prompt', 'a', 'b', 'c', 'd']);
  assert.equal(inbox.unread.size, 0);
});

// A real case: a restart lost an Inbox round while the SDK held it; the reattach restored it as unread, so the idle
// session never closed. The next day the person's message hit a usage limit inside that session, and the chat showed
// Working for 79 minutes with nothing in it.
test('an idle session whose message from before a restart never came ends, and the message starts the next turn', async () => {
  const inbox = new Inbox();
  inbox.restore('lost', { text: 'inbox round', evIds: ['e0'] });
  const run = { inbox, idle: true, live: new Set<string>() };
  assert.equal(inbox.hasRestored(), true);
  assert.equal(lostRestored(run), 1);
  assert.equal(inbox.unread.size, 0, 'nothing keeps the session open any more');
  assert.equal(inbox.closed, true);
  assert.deepEqual(inbox.left().map((p) => p.text), ['inbox round'], 'it waits for the next turn, not lost');
  assert.equal(lostRestored(run), 0, 'only once');
});

test('a restored message Claude Code acknowledged, or a session still at work, is left alone', async () => {
  const inbox = new Inbox();
  inbox.restore('read', { text: 'a', evIds: ['e1'] });
  inbox.ack('read', { parentUuid: null, sessionId: null });
  assert.equal(inbox.hasRestored(), false);
  assert.equal(lostRestored({ inbox, idle: true, live: new Set() }), 0);
  const busy = new Inbox();
  busy.restore('waits', { text: 'b', evIds: ['e2'] });
  assert.equal(lostRestored({ inbox: busy, idle: false, live: new Set() }), 0, 'mid-turn Claude Code may still read it');
  assert.equal(busy.unread.size, 1);
});

test('with background work still running, a lost message goes into the open session at once', async () => {
  const inbox = new Inbox();
  inbox.restore('lost', { text: 'round', evIds: ['e3'] });
  assert.equal(lostRestored({ inbox, idle: true, live: new Set(['sub1']) }), 1);
  assert.equal(inbox.closed, false);
  assert.equal(inbox.unread.size, 1, 'pushed again, under a new uuid');
  assert.equal(inbox.unread.has('lost'), false);
  assert.equal(await take(inbox) !== 'lost', true);
});
