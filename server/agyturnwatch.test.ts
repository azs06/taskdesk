// The silence watchdog (turnwatch.ts) end to end: an Antigravity turn whose agent stops sending anything and never
// answers session/prompt (seen live: agy's internal "agent_misalignment_response" step, a model error) ends as an error
// instead of keeping the chat "working" for good; the agent process is ended and the crash retry takes over.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-agy-silent-'));
const data = path.join(dir, 'data');
const log = path.join(dir, 'log');
const work = path.join(dir, 'work');
for (const d of [data, log, work]) fs.mkdirSync(d);
process.env.TASKDESK_DATA = data;
process.env.HOME = dir;
process.env.TASKDESK_PEOPLE_HOME = log;
process.env.TASKDESK_MODE = 'server';
process.env.TASKDESK_ACCOUNT_USAGE = 'off';
process.env.TASKDESK_MEMORY = 'off';
process.env.TASKDESK_RELAY = 'off';
// 1.8 s of silence ends the turn (checked every 450 ms) — enough headroom for the fake agent to start and emit its
// first updates before going silent.
process.env.TASKDESK_TURN_SILENCE_MIN = '0.03';

fs.writeFileSync(path.join(dir, 'sudo'), `#!/bin/bash\n[ "$1" = -n ] || exit 1\nshift\nexec "$@"\n`, { mode: 0o755 });

const fakeAgy = path.join(dir, 'fake-agy.mjs');
fs.writeFileSync(
  fakeAgy,
  `import fs from 'node:fs';
import readline from 'node:readline';
const L = process.env.FAKE_LOG;
const out = (m) => process.stdout.write(JSON.stringify(m) + '\\n');
process.on('SIGTERM', () => { fs.appendFileSync(L + '/agy.log', 'SIGTERM\\n'); process.exit(0); });
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line);
  if (m.method === 'initialize') out({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: 1 } });
  else if (m.method === 'session/new') out({ jsonrpc: '2.0', id: m.id, result: { sessionId: 'judge-1' } });
  else if (m.method === 'session/resume') out({ jsonrpc: '2.0', id: m.id, result: { sessionId: m.params.sessionId } });
  else if (m.method === 'session/cancel') fs.appendFileSync(L + '/agy.log', 'cancel\\n');
  else if (m.method === 'session/prompt') {
    fs.appendFileSync(L + '/agy.log', 'prompt\\n');
    // Some work, then nothing: no more updates and no answer to the prompt.
    out({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: m.params.sessionId, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Working on it.' } } } });
    out({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: m.params.sessionId, update: { sessionUpdate: 'tool_call', toolCallId: 't1', title: 'ls', kind: 'execute', status: 'completed', rawInput: { CommandLine: 'ls' } } } });
  } else if (m.method === 'session/close') out({ jsonrpc: '2.0', id: m.id, result: {} });
});
`,
);

fs.writeFileSync(
  path.join(dir, 'taskdesk-as'),
  `#!/bin/bash
L='${log}'
cmd=$1; shift
[ "$cmd" = stop ] && exit 0
user=$1 mode=$2 unit=$3; shift 3
while [ $# -gt 0 ] && [ "$1" != -- ]; do shift; done
[ "$1" = -- ] && shift
[ "$mode" = pty ] && exec bash "$@"
[ "$mode" = agy ] || exit 1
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
const { send, stop } = await import('./runner.ts');
import { until } from './testuntil.ts';

process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));

test('an Antigravity turn that goes silent and never ends is ended by the watchdog as an error', { timeout: 30_000 }, async () => {
  const t = store.createTask({
    prompt: 'silent agent',
    cwd: work,
    model: '',
    provider: 'antigravity',
    owner: 'sam',
    createdBy: { kind: 'person', person: 'sam' },
  });
  store.updateTask(t.id, { sessionId: 'agy-silent', sessionProvider: 'antigravity' });

  await send(t.id, 'please fix it', 'continue', 'person', undefined, { person: 'sam' });

  await until('the stalled turn ended with a retry note', () => {
    const task = store.getTask(t.id);
    return !task?.busy && store.getEvents(t.id).some((e) => e.kind === 'status' && /stopped answering/.test(e.text));
  });
  const note = store.getEvents(t.id).find((e) => e.kind === 'status' && /stopped answering/.test(e.text));
  assert.match((note as { text: string }).text, /^Google Antigravity stopped answering: nothing came from it for 1 minute, so Dreamshift ended the turn\. Trying again in 30 s \(1\/3\)\.$/);
  // The work it did before stays in the chat; the turn is no Stop.
  assert.ok(store.getEvents(t.id).some((e) => e.kind === 'assistant' && e.text.includes('Working on it.')));
  assert.notEqual(store.getTask(t.id)?.pending, 'stopped');
  // The agent was told to cancel and its process was ended.
  await until('the agent process ended', () => fs.existsSync(path.join(log, 'agy.log')) && fs.readFileSync(path.join(log, 'agy.log'), 'utf8').includes('cancel'));
  stop(t.id);
});
