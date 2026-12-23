// unsentLoopMessage: a restart before a loop turn wrote its session file left the model without the person's message;
// only then does the restart hand that message over instead of the restart note (resumeAfterRestart).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-unsentloop-'));
const data = path.join(dir, 'data');
fs.mkdirSync(path.join(data, 'loop'), { recursive: true });
process.env.TASKDESK_DATA = data;
process.env.HOME = dir;
process.env.TASKDESK_CLAUDE = path.join(dir, 'no-claude');

const store = await import('./store.ts');
const { unsentLoopMessage, notRead, stoppedEarlier } = await import('./runner.ts');

const task = (text: string, sessionId: string) => {
  const t = store.createTask({ prompt: text, cwd: dir, model: 'm' });
  store.addEvent(t.id, { kind: 'user', by: 'person', mode: 'continue', text });
  return { id: t.id, sessionId };
};

test('only a loop session without its file leaves the person\'s message unsent', () => {
  const cut = task('Count the files', 'loop-a');
  assert.equal(unsentLoopMessage(cut)?.text, 'Count the files');

  // The session file is there: the model had the message, the restart note goes as before.
  const had = task('List the folder', 'loop-b');
  fs.writeFileSync(path.join(data, 'loop', 'loop-b.json'), '{}');
  assert.equal(unsentLoopMessage(had), null);

  // Not the own loop, or incognito: unchanged.
  assert.equal(unsentLoopMessage(task('x', 'claude-session')), null);
  assert.equal(unsentLoopMessage({ ...task('x', 'loop-c'), incognito: true }), null);

  // The agent already answered: nothing is unsent.
  const answered = task('Hi', 'loop-d');
  store.addEvent(answered.id, { kind: 'assistant', text: 'Hello' });
  assert.equal(unsentLoopMessage(answered), null);
});

test('a restart recovers only queued rows that no other list holds (#3719)', () => {
  const { id } = task('Run the tests', 'claude-session');
  const row = (text: string) => store.addEvent(id, { kind: 'user', by: 'person', mode: 'continue', text, queued: true });
  const lost = row('Keep the API');
  const kept = row('Run lint');
  store.updateTask(id, { unread: [{ text: 'Run lint', evIds: [kept.id] }] });
  assert.deepEqual(notRead(store.getTask(id)!, []), [{ text: 'Keep the API', evIds: [lost.id] }]);
});

test('the restart note names the requests the person ended with Stop, and only those', () => {
  const chat = (...rows: Parameters<typeof store.addEvent>[1][]) => {
    const t = store.createTask({ prompt: 'x', cwd: dir, model: 'm' });
    for (const r of rows) store.addEvent(t.id, r);
    return stoppedEarlier(store.getEvents(t.id));
  };
  const says = (text: string) => ({ kind: 'user', by: 'person', mode: 'continue', text }) as const;
  const resume = { kind: 'user', by: 'system', mode: 'continue', text: 'Continue where you stopped.', resume: true } as const;
  const act = (text: string) => ({ kind: 'activity', act: 'stop', text }) as const;
  const stop = act('Stopped');

  const one = chat(says('Run the\n  migration'), stop, says('Run the tests'));
  assert.match(one, /pressed Stop earlier/);
  assert.deepEqual(one.match(/^- .*$/gm), ['- Run the migration)']);

  // Nothing was stopped; "Sent now" cuts a step short but ends no request.
  assert.equal(chat(says('Run the tests')), '');
  assert.equal(chat(says('Run the tests'), act('Sent now: the current step was stopped'), says('Only the server ones')), '');

  // A stop in a turn Dreamshift resumed is about the request before it, named once.
  assert.deepEqual(chat(says('Deploy'), stop, resume, stop, says('Lint')).match(/^- .*$/gm), ['- Deploy)']);

  // The last three, each cut to a line.
  const many = chat(...['a', 'b', 'c', 'd'.repeat(500)].flatMap((t) => [says(t), stop]), says('Lint')).match(/^- .*$/gm)!;
  assert.deepEqual(many.slice(0, 2), ['- b', '- c']);
  assert.ok(many.length === 3 && many[2].length < 210, many[2]);
});
