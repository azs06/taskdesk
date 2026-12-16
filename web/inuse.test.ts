import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inUseOf, rowInUse, type InUseAgent } from './inuse.ts';

const acct = (id: string, ready = true, limited = false): { id: string; ready: boolean; limited: boolean; room?: number | null } => ({ id, ready, limited });
const claude = (ready = true, limited = false): InUseAgent => ({ id: 'claude', claude: true, accounts: [acct('claude', ready, limited)] });
const codex = (...accounts: ReturnType<typeof acct>[]): InUseAgent => ({ id: 'codex', accounts });
const router = (ready = true, limited = false): InUseAgent => ({ id: 'openrouter', accounts: [acct('openrouter', ready, limited)] });

test('Automatic: the first subscription with room, only one across all agents', () => {
  const agents = [claude(), codex(acct('codex'), acct('codex-2'))];
  assert.deepEqual(inUseOf(agents, null, ['claude', 'codex']), { agent: 'claude', account: 'claude' });
  assert.deepEqual(inUseOf(agents, { provider: 'auto' }, ['codex', 'claude']), { agent: 'codex', account: 'codex' });
});

test('Automatic: Claude out moves it to the next auto provider, its first account with room', () => {
  const agents = [claude(true, true), codex(acct('codex', true, true), acct('codex-2', false), acct('codex-3'))];
  assert.deepEqual(inUseOf(agents, null, ['claude', 'codex']), { agent: 'codex', account: 'codex-3' });
});

test('a fixed default comes first, also before the provider order', () => {
  const agents = [claude(), codex(acct('codex'))];
  assert.deepEqual(inUseOf(agents, { provider: 'codex' }, ['claude', 'codex']), { agent: 'codex', account: 'codex' });
  assert.deepEqual(inUseOf([...agents, router()], { provider: 'openrouter' }, ['claude', 'codex', 'openrouter'], 'order', null, { openrouter: 'ask' }), { agent: 'openrouter', account: 'openrouter' });
});

test('a fixed default without room: the first auto provider with room; none: the default keeps it', () => {
  const agents = [claude(), codex(acct('codex', true, true))];
  assert.deepEqual(inUseOf(agents, { provider: 'codex' }, ['claude', 'codex']), { agent: 'claude', account: 'claude' });
  const out = [claude(true, true), codex(acct('codex', true, true))];
  assert.deepEqual(inUseOf(out, { provider: 'codex' }, ['claude', 'codex']), { agent: 'codex', account: 'codex' });
  assert.equal(inUseOf(out, null, ['claude', 'codex']), null);
});

test('a default whose provider is gone counts as Automatic', () => {
  assert.deepEqual(inUseOf([claude()], { provider: 'gone' }, ['claude']), { agent: 'claude', account: 'claude' });
});

test('rows: Claude by its active account, the others by id; an older server keeps the old rule', () => {
  const inUse = { agent: 'codex', account: 'codex-2' };
  assert.equal(rowInUse(inUse, { claude: true, active: true }, true), false);
  assert.equal(rowInUse(inUse, { id: 'codex-2' }, false), true);
  assert.equal(rowInUse(inUse, { id: 'codex' }, true), false);
  assert.equal(rowInUse({ agent: 'claude', account: 'claude' }, { claude: true, active: true }, false), true);
  assert.equal(rowInUse({ agent: 'claude', account: 'claude' }, { claude: true, active: false }, false), false);
  assert.equal(rowInUse(null, { id: 'codex' }, true), false);
  assert.equal(rowInUse(undefined, { id: 'codex' }, true), true);
});

test('"Most room left": the free auto account with the most room, across agents; a fixed default still first', () => {
  const agents: InUseAgent[] = [
    { id: 'claude', claude: true, accounts: [{ ...acct('claude'), room: 20 }] },
    codex({ ...acct('codex'), room: 50 }, { ...acct('codex-2'), room: 90 }, { ...acct('codex-3', true, true), room: 100 }),
  ];
  assert.deepEqual(inUseOf(agents, null, ['claude', 'codex'], 'room'), { agent: 'codex', account: 'codex-2' });
  assert.deepEqual(inUseOf(agents, null, ['claude', 'codex'], 'order'), { agent: 'claude', account: 'claude' });
  assert.deepEqual(inUseOf(agents, { provider: 'claude' }, ['claude', 'codex'], 'room'), { agent: 'claude', account: 'claude' });
});

test('a manual pick lasts until exhausted, without changing order, most room left, or ask-first rules (#3824, #3865)', () => {
  const pick = { agent: 'codex', account: 'codex-2' };
  const agents = [claude(), router(), codex({ ...acct('codex'), room: 90 }, { ...acct('codex-2'), room: 10 })];
  const order = ['claude', 'openrouter', 'codex'];
  const modes = { claude: 'auto' as const, openrouter: 'ask' as const, codex: 'auto' as const };
  for (const by of ['order', 'room'] as const) assert.deepEqual(inUseOf(agents, null, order, by, pick, modes), pick);
  // Once the manually chosen account hits its limit, normal routing and ask-first rules resume.
  agents[2].accounts[1].limited = true;
  assert.deepEqual(inUseOf(agents, null, order, 'order', pick, modes), { agent: 'claude', account: 'claude' });
  // When Claude is also limited, the walk stops at OpenRouter (ask first) instead of skipping behind it to Codex.
  agents[0].accounts[0].limited = true;
  assert.equal(inUseOf(agents, null, order, 'order', pick, modes), null);
  assert.equal(inUseOf(agents, null, order, 'room', pick, modes), null);
  // With Codex ahead of OpenRouter (or OpenRouter flipped to auto), Automatic takes the auto provider with room.
  assert.deepEqual(inUseOf(agents, null, ['claude', 'codex', 'openrouter'], 'order', pick, modes), { agent: 'codex', account: 'codex' });
  assert.deepEqual(inUseOf(agents, null, order, 'order', pick, { ...modes, openrouter: 'auto' }), { agent: 'openrouter', account: 'openrouter' });
});

test('an install with only an ask-first provider configured still marks that default provider in use', () => {
  assert.deepEqual(inUseOf([claude(false, false), router(true, false)], null, ['claude', 'openrouter'], 'order', null, { claude: 'auto', openrouter: 'ask' }), {
    agent: 'openrouter',
    account: 'openrouter',
  });
});
