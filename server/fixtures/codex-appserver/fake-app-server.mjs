// A stand-in for `codex app-server --listen stdio://` in codexturn.test.ts: it plays a recorded turn (a .jsonl file
// here, one message the app-server sent per line). Each request the client sends gets the next recorded answer (with
// the request's id), after the recorded messages before it; after an answer the messages up to the next answer follow
// at once. So a turn plays to its end after turn/start, and the interrupt recording waits for turn/interrupt.
// FAKE_LOG: a file that gets each message the client sent. FAKE_UA: another userAgent. FAKE_HOOKS: 'trust' (the
// thread lists the session's hooks as trusted when its config trusted them), 'ignore' (never trusted). FAKE_ASK: a
// request of its own before the turn's messages. FAKE_EXIT: exit with this code right after turn/start's answer.
import fs from 'node:fs';
import readline from 'node:readline';

const lines = fs.readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
let at = 0;
let config = {};
const send = (m) => process.stdout.write(`${JSON.stringify(m)}\n`);
const log = (m) => process.env.FAKE_LOG && fs.appendFileSync(process.env.FAKE_LOG, `${JSON.stringify(m)}\n`);
const flush = () => {
  while (at < lines.length && lines[at].method !== undefined) send(lines[at++]);
};

readline.createInterface({ input: process.stdin }).on('line', (l) => {
  const m = JSON.parse(l);
  log(m);
  if (m.id === undefined || m.method === undefined) return; // a notification or an answer to the fake's own request
  if (m.method === 'thread/start' || m.method === 'thread/resume') config = m.params.config ?? {};
  if (m.method === 'hooks/list') {
    const state = config.hooks?.state ?? {};
    const hooks = m.params.cwds
      ? [{ key: '/repo/.codex/hooks.json:pre_tool_use:0:0', currentHash: 'sha256:repo', trustStatus: 'untrusted' }]
      : Object.entries(state).map(([key, v]) => ({ key, currentHash: v.trusted_hash, trustStatus: process.env.FAKE_HOOKS === 'ignore' ? 'untrusted' : 'trusted' }));
    send({ id: m.id, result: { data: [{ cwd: '/work', hooks, warnings: [], errors: [] }] } });
    return;
  }
  flush();
  const answer = lines[at++];
  if (!answer) return;
  send(m.method === 'initialize' && process.env.FAKE_UA ? { id: m.id, result: { ...answer.result, userAgent: process.env.FAKE_UA } } : { ...answer, id: m.id });
  if (m.method === 'turn/start') {
    if (process.env.FAKE_EXIT) {
      process.stderr.write('fake: the turn broke\n');
      process.exit(Number(process.env.FAKE_EXIT));
    }
    if (process.env.FAKE_ASK) send({ id: 'ask-1', method: process.env.FAKE_ASK, params: {} });
  }
  flush();
});
process.stdin.on('end', () => process.exit(0));
