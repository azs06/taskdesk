// An Antigravity turn whose relay is already gone after a service restart (taskdesk-as attach exits 75 with
// "taskdesk-relay: the session is gone"): recover() falls back to resuming the session instead of failing the task
// with "Antigravity ended (exit 75): taskdesk-relay: the session is gone", even when snap.pending had a replayed line.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-agy-reattach-'));
const data = path.join(dir, 'data');
const log = path.join(dir, 'log');
const work = path.join(dir, 'work');
for (const d of [data, log, work]) fs.mkdirSync(d);
process.env.TASKDESK_DATA = data;
process.env.HOME = dir;
process.env.TASKDESK_PEOPLE_HOME = log;
process.env.TASKDESK_MODE = 'server';
process.env.TASKDESK_ACCOUNT_USAGE = 'off';
process.env.TASKDESK_RELAY = 'off';

fs.writeFileSync(path.join(dir, 'sudo'), `#!/bin/bash\n[ "$1" = -n ] || exit 1\nshift\nexec "$@"\n`, { mode: 0o755 });

// Fake agy ACP process: handles initialize, session/new, session/resume, session/prompt, session/close; logs task prompts.
const fakeAgy = path.join(dir, 'fake-agy.mjs');
fs.writeFileSync(
  fakeAgy,
  `import fs from 'node:fs';
import readline from 'node:readline';
const L = process.env.FAKE_LOG;
let pending;
const out = (m) => process.stdout.write(JSON.stringify(m) + '\\n');
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line);
  if (m.method === 'initialize') out({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: 1 } });
  else if (m.method === 'session/new') out({ jsonrpc: '2.0', id: m.id, result: { sessionId: 'judge-1' } });
  else if (m.method === 'session/resume') out({ jsonrpc: '2.0', id: m.id, result: { sessionId: m.params.sessionId } });
  else if (m.method === 'session/cancel' && pending) {
    fs.writeFileSync(L + '/cancelled', m.params.sessionId);
    out({ jsonrpc: '2.0', id: pending, result: { stopReason: 'cancelled' } });
  }
  else if (m.method === 'session/prompt') {
    const text = (m.params.prompt || []).map((p) => p.text || '').join('');
    if (m.params.sessionId === 'judge-1') {
      out({ jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '{"action":"escalate","reason":"done"}' } } } });
      out({ jsonrpc: '2.0', id: m.id, result: { stopReason: 'end_turn' } });
      return;
    }
    fs.appendFileSync(L + '/prompts', JSON.stringify({ sessionId: m.params.sessionId, text }) + '\\n');
    if (m.params.sessionId === 'agy-busy' && text.includes('long-running step')) {
      pending = m.id;
      return;
    }
    out({ jsonrpc: '2.0', method: 'session/update', params: { update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Continued cleanly after restart.' } } } });
    out({ jsonrpc: '2.0', id: m.id, result: { stopReason: 'end_turn' } });
  } else if (m.method === 'session/close') out({ jsonrpc: '2.0', id: m.id, result: {} });
});
`,
);

// Fake taskdesk-as: `attach` fails like a gone unit (stderr + exit 75), `start ... agy` runs fakeAgy, `stop` is a no-op.
fs.writeFileSync(
  path.join(dir, 'taskdesk-as'),
  `#!/bin/bash
L='${log}'
cmd=$1; shift
if [ "$cmd" = attach ]; then
  echo "attach $*" >> "$L/calls"
  echo "taskdesk-relay: the session is gone" >&2
  exit 75
fi
if [ "$cmd" = stop ]; then
  echo "stop $*" >> "$L/calls"
  exit 0
fi
user=$1 mode=$2 unit=$3; shift 3
echo "start $mode $unit" >> "$L/calls"
while [ $# -gt 0 ] && [ "$1" != -- ]; do shift; done
[ "$1" = -- ] && shift
# A script as the person (the code snapshot before a turn, gitsnap.ts): plain bash.
[ "$mode" = pty ] && exec bash "$@"
FAKE_LOG=$L exec '${process.execPath}' '${fakeAgy}'
`,
  { mode: 0o755 },
);
process.env.TASKDESK_RUNAS_SUDO = path.join(dir, 'sudo');
process.env.TASKDESK_RUNAS_WRAPPER = path.join(dir, 'taskdesk-as');

const person = (id: string, name: string) => ({
  id,
  name,
  logins: [`${id}@example.com`],
  linuxUser: `td-${id}`,
  admin: true,
  git: { name, email: `${id}@example.com` },
  gateway: { port: 1 },
  accountOrder: [],
  allowAgentWake: 'notify',
});
fs.writeFileSync(path.join(data, 'people.json'), JSON.stringify({ people: [person('sam', 'Sam')] }));
fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ name: 'Server' }));
fs.writeFileSync(path.join(data, 'providers.json'), JSON.stringify([{ id: 'antigravity', kind: 'antigravity', name: 'Google Antigravity', models: [] }]));

const store = await import('./store.ts');
const { recover } = await import('./runner.ts');
const { unitForTask } = await import('./runas.ts');
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));

import { until } from './testuntil.ts';

test('recover: Antigravity reattach with exit 75 (session gone) falls back to resumeAfterRestart without error', async () => {
  const t = store.createTask({
    prompt: 'fix it',
    cwd: work,
    model: '',
    provider: 'antigravity',
    owner: 'sam',
    createdBy: { kind: 'person', person: 'sam' },
  });
  const unit = unitForTask(t.id);
  store.updateTask(t.id, {
    busy: true,
    status: 'working',
    sessionId: 'agy-sess-1',
    sessionProvider: 'antigravity',
    relay: {
      unit,
      offset: 1234,
      // Include a pending replayed JSON-RPC request to ensure replay does not falsely set run.lastMsgAt.
      pending: ['{"jsonrpc":"2.0","id":9,"method":"session/request_permission","params":{"options":[]}}'],
      at: Date.now(),
      run: {
        mode: 'continue',
        fresh: false,
        scheduled: false,
        person: 'sam',
        tools: [],
        outcome: { ask: null, done: null, lastText: '', error: null, aborted: false, limit: null },
      },
      engine: {
        kind: 'antigravity',
        sessionId: 'agy-sess-1',
        promptId: 4,
        nextId: 5,
        text: '',
        servers: ['taskdesk'],
      },
    } as never,
  });

  recover();

  await until('resumed Antigravity prompt ran', () => fs.existsSync(path.join(log, 'prompts')));
  await until('resumed turn finished', () => {
    const task = store.getTask(t.id);
    const evs = store.getEvents(t.id);
    return !task?.busy && evs.some((e) => e.kind === 'assistant' && e.text.includes('Continued cleanly after restart.'));
  });

  const evs = store.getEvents(t.id);
  const errors = evs.filter((e) => e.kind === 'error');
  assert.deepEqual(errors, [], 'no exit-75 error should be shown in chat');

  const prompts = fs.readFileSync(path.join(log, 'prompts'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { sessionId: string; text: string });
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].sessionId, 'agy-sess-1');
  assert.match(prompts[0].text, /Taskdesk service restarted while you were working/);
});

test('Antigravity Send now cancels the running step and delivers through the selected reply once', { timeout: 30_000 }, async () => {
  const { send, sendNow, stop } = await import('./runner.ts');
  const { id } = store.createTask({ prompt: 'p', cwd: work, model: '', provider: 'antigravity', owner: 'sam', createdBy: { kind: 'person', person: 'sam' } });
  store.updateTask(id, { sessionId: 'agy-busy', sessionProvider: 'antigravity' });
  const file = path.join(log, 'prompts');
  const prompts = () => fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as { sessionId: string; text: string }).filter((p) => p.sessionId === 'agy-busy') : [];
  const first = send(id, 'long-running step', 'continue');
  try {
    await until('Antigravity is working', () => prompts().length === 1);
    for (const text of ['earlier reply', 'urgent reply', 'later reply']) await send(id, text, 'continue', 'person', undefined, { person: 'sam' });
    const ev = store.getEvents(id).find((e) => e.kind === 'user' && e.text === 'urgent reply');
    assert.ok(ev?.kind === 'user' && ev.queued);
    await sendNow(id, ev.id);
    await until('selected and later replies both arrived', () => prompts().length >= 3);
    await first;
    assert.equal(fs.readFileSync(path.join(log, 'cancelled'), 'utf8'), 'agy-busy');
    assert.deepEqual(prompts().map((p) => p.text.match(/(?:earlier|urgent|later) reply/g)), [null, ['earlier reply', 'urgent reply'], ['later reply']]);
  } finally {
    stop(id);
  }
});
