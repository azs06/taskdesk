import test from 'node:test';
import assert from 'node:assert/strict';
import { accountOf, antigravityErrorStatus, cannotRunText, catalogExisting, claudeCannotRun, defaultKeyName, firstWorking, inferProvider, pickKey, probeAntigravity, refusedModel, takesCap, nearAddress, needsKey, parseCodexRateLimits, parseOpenRouterUsage, withCustomKey, type Provider } from './providers.ts';

const claude: Provider = { id: 'claude', kind: 'claude', name: 'Claude', models: ['opus', 'sonnet'] };
const openrouter: Provider = { id: 'openrouter', kind: 'openrouter', name: 'OpenRouter', models: ['moonshotai/kimi-k3.1-pro', 'shared/model'] };
const local: Provider = { id: 'ollama', kind: 'ollama', name: 'Ollama', models: ['shared/model'] };
const providers = [claude, openrouter, local];

test('a model-only task uses the one provider that offers the model', () => {
  assert.equal(inferProvider('moonshotai/kimi-k3.1-pro', 'claude', providers), 'openrouter');
  assert.equal(inferProvider(' opus ', 'openrouter', providers), 'claude');
});

test('an unlisted vendor/model id goes to the one OpenRouter provider', () => {
  assert.equal(inferProvider('moonshotai/kimi-k3.1-pro', 'claude', [claude, { ...openrouter, models: [] }]), 'openrouter');
  assert.equal(inferProvider('moonshotai/kimi-k3.1-pro', 'claude', [claude]), 'claude');
  assert.equal(inferProvider('moonshotai/kimi-k3.1-pro', 'claude', [claude, openrouter, { ...openrouter, id: 'or2' }]), 'claude');
});

test('an unknown or missing model keeps the default provider', () => {
  assert.equal(inferProvider('not-in-the-list', 'openrouter', providers), 'openrouter');
  assert.equal(inferProvider(undefined, 'openrouter', providers), 'openrouter');
  assert.equal(inferProvider('', 'openrouter', providers), 'openrouter');
});

test('a model offered by several providers keeps the default provider', () => {
  assert.equal(inferProvider('shared/model', 'claude', providers), 'claude');
});

test('Antigravity and Codex run on other places only when moved there, and keep an empty "default model" entry', async () => {
  const { elsewhereProblem, runsElsewhere, KINDS, engineOf } = await import('./providers.ts');
  const agy: Provider = { id: 'antigravity', kind: 'antigravity', name: 'Google Antigravity', models: [''] };
  const codex: Provider = { id: 'codex', kind: 'codex', name: 'OpenAI Codex', models: [''] };
  assert.equal(engineOf(agy), 'antigravity');
  assert.equal(elsewhereProblem(agy, 'Build box', 'This Mac', true), null);
  assert.equal(runsElsewhere(agy), false);
  assert.equal(elsewhereProblem(codex, 'Build box', 'This Mac', true), null);
  assert.equal(runsElsewhere(codex), false);
  assert.deepEqual(KINDS.antigravity.models, ['']);
  assert.equal(KINDS.antigravity.keyOptional, true);
});

test('parseCodexRateLimits reads single and multi-bucket Codex rate-limit snapshots', () => {
  assert.deepEqual(
    parseCodexRateLimits({
      rateLimits: {
        limitId: 'codex',
        primary: { usedPercent: 100, resetsAt: 1_796_485_410, windowDurationMins: 300 },
        secondary: { usedPercent: 42, resetsAt: 1_797_000_000, windowDurationMins: 10080 },
      },
    }),
    [
      { group: 'Codex', window: '5h', pct: 100, resetsAt: 1_796_485_410_000 },
      { group: 'Codex', window: 'week', pct: 42, resetsAt: 1_797_000_000_000 },
    ],
  );
  assert.deepEqual(
    parseCodexRateLimits({
      rateLimitsByLimitId: {
        codex: { limitId: 'codex', limitName: 'Codex', primary: { usedPercent: 25, resetsAt: 1_796_485_410, windowDurationMins: 300 } },
        spark: { limitId: 'spark', limitName: 'GPT-5.3 Spark', primary: { usedPercent: 100, resetsAt: 1_796_489_000, windowDurationMins: 1440 } },
      },
    }),
    [
      { group: 'Codex', window: '5h', pct: 25, resetsAt: 1_796_485_410_000 },
      { group: 'GPT-5.3 Spark', window: 'day', pct: 100, resetsAt: 1_796_489_000_000 },
    ],
  );
  assert.deepEqual(parseCodexRateLimits(null), []);
});

test('parseOpenRouterUsage turns resetting spending caps into usage windows and ignores prepaid balances', () => {
  // Saturday 2026-12-05T14:00:00Z
  const now = Date.UTC(2026, 11, 5, 14, 0, 0);
  assert.deepEqual(parseOpenRouterUsage({ limit: 50, limit_remaining: 0, limit_reset: 'daily' }, now), [
    { group: 'OpenRouter', window: 'day', pct: 100, resetsAt: Date.UTC(2026, 11, 6, 0, 0, 0) },
  ]);
  assert.deepEqual(parseOpenRouterUsage({ limit: 100, limit_remaining: 25, limit_reset: 'weekly' }, now), [
    { group: 'OpenRouter', window: 'week', pct: 75, resetsAt: Date.UTC(2026, 11, 7, 0, 0, 0) },
  ]);
  assert.deepEqual(parseOpenRouterUsage({ limit: 200, limit_remaining: 150, limit_reset: 'monthly' }, now), [
    { group: 'OpenRouter', window: 'month', pct: 25, resetsAt: Date.UTC(2027, 0, 1, 0, 0, 0) },
  ]);
  assert.deepEqual(parseOpenRouterUsage({ limit: 50, limit_remaining: 42.14, limit_reset: null }, now), []);
  assert.deepEqual(parseOpenRouterUsage({ limit: null, limit_remaining: null, limit_reset: null }, now), []);
});

test('codexPlanOf: the ChatGPT plan Codex reports with its rate limits; nothing else', async () => {
  const { codexPlanOf } = await import('./providers.ts');
  assert.equal(codexPlanOf({ rateLimits: { planType: 'plus', primary: { usedPercent: 3 } } }), 'plus');
  assert.equal(codexPlanOf({ rateLimits: { planType: 'unknown' } }), null);
  assert.equal(codexPlanOf({ rateLimits: {} }), null);
  assert.equal(codexPlanOf(null), null);
});

test('custom endpoints: only an address nearby may go without a key by itself (#874)', () => {
  const near = [
    'http://127.0.0.1:4000', 'http://localhost:4000', 'http://[::1]:4000', 'https://[::ffff:127.0.0.1]', 'https://10.0.0.5', 'https://192.168.1.20:8443', 'https://172.20.0.2',
    'https://169.254.10.1', 'https://100.64.0.7', 'https://[fd12:3456::1]', 'https://[fc00::5]', 'https://[fe80::1]', 'https://[febf::1]',
    'https://gpu.local', 'https://proxy.lan', 'https://llm.internal', 'https://gpu.tail0000.ts.net',
  ];
  for (const u of near) assert.equal(nearAddress(u), true, u);
  const far = ['https://api.example.com', 'https://203.0.113.5', 'https://198.51.100.7', 'https://[2001:db8::1]', 'https://[::ffff:203.0.113.5]', 'https://[fd::1]', 'not a url', ''];
  for (const u of far) assert.equal(nearAddress(u), false, u);
});

test('custom endpoints: the default key name comes from the host, so another host never gets this key', () => {
  assert.equal(defaultKeyName('https://llm.example.com'), 'CUSTOM_LLM_EXAMPLE_COM_API_KEY');
  assert.equal(defaultKeyName('https://llm.example.com:8443/api'), 'CUSTOM_LLM_EXAMPLE_COM_API_KEY');
  assert.notEqual(defaultKeyName('https://a.example.com'), defaultKeyName('https://b.example.com'));
  assert.equal(defaultKeyName('not a url'), 'CUSTOM_API_KEY');
  const long = defaultKeyName(`https://${'very-long-name.'.repeat(6)}example.com`);
  assert.match(long, /^[A-Z][A-Z0-9_]{1,63}$/);
  assert.notEqual(long, defaultKeyName(`https://${'very-long-name.'.repeat(6)}example.org`));
});

test('custom endpoints at read time: a key name unless nearby or "No key", /v1 taken off', () => {
  const remote: Provider = { id: 'custom', kind: 'anthropic', name: 'Gateway', baseUrl: 'https://llm.example.com', models: [] };
  assert.equal(withCustomKey(remote).key, 'CUSTOM_LLM_EXAMPLE_COM_API_KEY');
  assert.equal(withCustomKey({ ...remote, key: 'MINE' }).key, 'MINE');
  assert.equal(withCustomKey({ ...remote, keyless: true }).key, undefined);
  assert.equal(withCustomKey({ ...remote, baseUrl: 'http://127.0.0.1:4000' }).key, undefined);
  assert.equal(withCustomKey({ ...remote, baseUrl: 'https://llm.example.com/v1' }).baseUrl, 'https://llm.example.com');
  assert.equal(withCustomKey({ ...local, baseUrl: 'https://llm.example.com' }).key, undefined);
  // The agent loop and Claude Code ask the same rule: a chosen "No key" never needs one; OpenRouter always does.
  assert.equal(needsKey(withCustomKey(remote)), true);
  assert.equal(needsKey(withCustomKey({ ...remote, keyless: true })), false);
  assert.equal(needsKey(local), false);
  assert.equal(needsKey(openrouter), true);
});

test('keyHelperCommand: the kit reads the key from the vaults on every platform, quoted for the shell Claude Code runs it in', async () => {
  const { keyHelperCommand } = await import('./providers.ts');
  const base = { key: 'OPENROUTER_API_KEY' };
  // Mac and Linux: sh quoting (a path with a quote stays one word).
  assert.equal(
    keyHelperCommand({ ...base, platform: 'darwin', node: '/opt/homebrew/bin/node', kit: '/Users/a/.taskdesk/app/kit/bin/taskdesk' }),
    "'/opt/homebrew/bin/node' '/Users/a/.taskdesk/app/kit/bin/taskdesk' secret get OPENROUTER_API_KEY",
  );
  assert.equal(
    keyHelperCommand({ ...base, platform: 'linux', node: '/usr/bin/node', kit: "/home/o'brien/.taskdesk/app/kit/bin/taskdesk" }),
    "'/usr/bin/node' '/home/o'\\''brien/.taskdesk/app/kit/bin/taskdesk' secret get OPENROUTER_API_KEY",
  );
  // Windows: cmd.exe quoting (single quotes mean nothing there; paths often hold spaces).
  const win = keyHelperCommand({ ...base, platform: 'win32', node: 'C:\\Program Files\\nodejs\\node.exe', kit: 'C:\\Users\\Ann Lee\\.taskdesk\\app\\kit\\bin\\taskdesk' });
  assert.equal(win, '"C:\\Program Files\\nodejs\\node.exe" "C:\\Users\\Ann Lee\\.taskdesk\\app\\kit\\bin\\taskdesk" secret get OPENROUTER_API_KEY');
  assert.doesNotMatch(win, /'/);
  assert.throws(() => keyHelperCommand({ ...base, key: 'bad; rm -rf /', platform: 'linux', node: 'n', kit: 'k' }));
});

test('accountOf: every Codex or Antigravity provider but the first is an account of its own', () => {
  assert.equal(accountOf({ id: 'codex', kind: 'codex' }), undefined);
  assert.equal(accountOf({ id: 'codex-2', kind: 'codex' }), 'codex-2');
  assert.equal(accountOf({ id: 'antigravity', kind: 'antigravity' }), undefined);
  assert.equal(accountOf({ id: 'antigravity-3', kind: 'antigravity' }), 'antigravity-3');
  assert.equal(accountOf({ id: 'openrouter-2', kind: 'openrouter' }), undefined);
  assert.equal(accountOf({ id: 'kiro-2', kind: 'acp' }), undefined);
  assert.equal(accountOf({ id: 'codex-fb', kind: 'codex' }), undefined, 'an id the add call does not make keeps the own sign-in');
});

test('a model the Claude login cannot run: other providers\' ids, never Claude\'s own names (#1600)', () => {
  const withGemma = [...providers, { ...local, id: 'ollama-2', models: ['gemma4:e4b', 'qwen-coder'] }];
  for (const m of ['gemma4:e4b', 'moonshotai/kimi-k3.1-pro', 'qwen-coder']) assert.equal(claudeCannotRun(m, withGemma), true, m);
  for (const m of [undefined, '', '  ', 'opus', 'sonnet', 'claude-opus-5-5', 'claude-fable-5-2[1m]', 'us.anthropic.claude-sonnet-5-5', 'opus[1m]', 'some-new-name'])
    assert.equal(claudeCannotRun(m, withGemma), false, String(m));
});

test('the model Claude Code refused, from either form of its error (#1600)', () => {
  // Older Claude Code exits with this on stderr (the bug report); the SDK puts the stderr tail into its error.
  assert.equal(refusedModel('Claude Code process exited with code 1. stderr: [claude-code:unrecognized_model] {"model":"gemma4:e4b","query_source":"sdk"}'), 'gemma4:e4b');
  assert.equal(refusedModel('Claude Code process exited with code 1. stderr: [claude-code:unrecognized_model] {"query_source":"sdk"}'), '');
  // Newer Claude Code ends the turn with this result (checked against a fake API that answers 404 for the model).
  assert.equal(refusedModel("Claude Code returned an error result: There's an issue with the selected model (gemma4:e4b). It may not exist or you may not have access to it."), 'gemma4:e4b');
  assert.equal(refusedModel("There's an issue with the selected model (llama3.2:3b). It may not exist or you may not have access to it."), 'llama3.2:3b');
  for (const e of [null, undefined, '', 'Claude Code process exited with code 1', 'API Error: 529 overloaded', 'The agent wrote about the selected model in a file.'])
    assert.equal(refusedModel(e), null, String(e));
});

test('plain words for a model Claude Code cannot run: which model, why, where to pick another (#1600)', () => {
  const ollama: Provider = { id: 'ollama-2', kind: 'ollama', name: 'Ollama', models: ['gemma4:e4b'] };
  assert.equal(
    cannotRunText('gemma4:e4b', claude, [claude, ollama]),
    'Claude Code cannot run the model gemma4:e4b on Claude: it runs Claude models only. Pick a Claude model, or the same model on Ollama: ⌘⇧M (⌘K → Model…).',
  );
  assert.equal(
    cannotRunText('gemma4:e4b', claude, [claude]),
    'Claude Code cannot run the model gemma4:e4b on Claude: it runs Claude models only. Pick a Claude model: ⌘⇧M (⌘K → Model…). A local model needs Ollama or LM Studio first (⇧A).',
  );
  assert.equal(
    cannotRunText('gemma4:e4b', ollama, [claude, ollama]),
    'Claude Code cannot run the model gemma4:e4b: Ollama does not have it. Download it (ollama pull gemma4:e4b) or pick another model: ⌘⇧M (⌘K → Model…).',
  );
  assert.equal(
    cannotRunText('my-model', { id: 'lms', kind: 'lmstudio', name: 'LM Studio', models: [] }),
    'Claude Code cannot run the model my-model: LM Studio does not know it. Pick another model: ⌘⇧M (⌘K → Model…).',
  );
});

test('catalogExisting returns only lightweight provider summaries without endpoints or key names', () => {
  const list: Provider[] = [
    claude,
    { id: 'gw', kind: 'anthropic', name: 'Gateway', baseUrl: 'https://gw.example.com', key: 'CUSTOM_GW_KEY', models: ['m1'], loop: true },
    { id: 'kiro', kind: 'acp', agent: 'kiro', name: 'Kiro', key: 'AGENT_KIRO_KEY', models: [''] },
  ];
  assert.deepEqual(catalogExisting(list), [
    { id: 'claude', kind: 'claude', name: 'Claude' },
    { id: 'gw', kind: 'anthropic', name: 'Gateway' },
    { id: 'kiro', kind: 'acp', name: 'Kiro', agent: 'kiro' },
  ]);
});

test('tierModelsFor: OpenRouter without a list of its own gets the open models of the week, never a Claude name', async () => {
  const { tierModelsFor } = await import('./providers.ts');
  const { openModel } = await import('./openmodels.ts');
  const t = await tierModelsFor({ id: 'or-empty', kind: 'openrouter', name: 'OpenRouter', models: [] }, null);
  assert.deepEqual(t, { strong: openModel('best'), fast: openModel('cheap') });
  assert.ok(t.fast && !/sonnet|haiku|opus/.test(t.fast));
});

test('probeAntigravity runs models before /usage sequentially and skips /usage on failure', async () => {
  const calls: string[][] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const ok = await probeAntigravity(async (args) => {
    calls.push(args);
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await Promise.resolve();
    inFlight--;
    if (args[0] === 'models') {
      return { ok: true, out: 'Fetching available models...\ngemini-4-neon-high\tGemini 4 Neon (High)\n' };
    }
    return { ok: true, out: 'Gemini Models\tFive Hour Limit Remaining\t90%\t2026-12-15T20:00:00Z\n' };
  });
  assert.equal(maxInFlight, 1, 'agy models and /usage must not run concurrently');
  assert.deepEqual(calls, [['models'], ['-p', '/usage']]);
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.usage.length, 1);

  const failedCalls: string[][] = [];
  const failed = await probeAntigravity(async (args) => {
    failedCalls.push(args);
    return { ok: false, out: 'Error: reauth required by Google Workspace policy' };
  });
  assert.deepEqual(failedCalls, [['models']], '/usage must not run when models fails');
  assert.deepEqual(failed, { ok: false, out: 'Error: reauth required by Google Workspace policy' });

  const usageFail = await probeAntigravity(async (args) => {
    if (args[0] === 'models') return { ok: true, out: 'gemini-4-neon-high\tGemini 4 Neon (High)\n' };
    return { ok: false, out: 'timeout' };
  });
  assert.deepEqual(usageFail, { ok: true, usage: [] });
  const challenge = 'VALIDATION_REQUIRED: verify your Google account';
  const verify = await probeAntigravity(async (args) => ({ ok: true, out: args[0] === 'models' ? 'gemini-4-neon-high\tGemini 4 Neon' : challenge }));
  assert.deepEqual(verify, { ok: false, out: challenge });
});

test('antigravityErrorStatus only says Not signed in for auth errors or empty output', () => {
  assert.equal(antigravityErrorStatus(''), 'Not signed in: sign in with your Google account');
  assert.equal(antigravityErrorStatus('   \n  '), 'Not signed in: sign in with your Google account');
  assert.equal(
    antigravityErrorStatus('Fetching available models...\nError: Please sign in to view available models.'),
    'Not signed in: sign in with your Google account',
  );
  assert.equal(
    antigravityErrorStatus('Fetching available models...\nError: invalid_grant: reauth required'),
    'Error: invalid_grant: reauth required',
  );
  assert.equal(antigravityErrorStatus('ETIMEDOUT contacting cloudcode-pa.googleapis.com'), 'ETIMEDOUT contacting cloudcode-pa.googleapis.com');
  assert.equal(antigravityErrorStatus('x'.repeat(200)).length, 160);
});

test('takesCap: the subscription sign-ins take a usage cap like a Claude account (Codex, Antigravity, Grok Build)', () => {
  assert.equal(takesCap({ kind: 'codex' }), true);
  assert.equal(takesCap({ kind: 'antigravity' }), true);
  assert.equal(takesCap({ kind: 'acp', agent: 'grok-build' }), true);
  assert.equal(takesCap({ kind: 'acp', agent: 'kiro' }), false);
  assert.equal(takesCap({ kind: 'openrouter' }), false);
});

test('pickKey: a working own key stays private; a missing or refused own key uses a shared key', () => {
  const shared = [{ key: 'shared-key', source: 'tim', refused: false }];
  assert.deepEqual(pickKey('own-key', false, shared), { key: 'own-key' });
  assert.deepEqual(pickKey('own-key', true, shared), { key: 'shared-key', sharedFrom: 'tim' });
  assert.deepEqual(pickKey(null, false, shared), { key: 'shared-key', sharedFrom: 'tim' });
  assert.deepEqual(pickKey('own-key', true, [{ key: 'shared-key', source: 'tim', refused: true }]), { key: 'own-key' });
  assert.deepEqual(pickKey('own-key', true, []), { key: 'own-key' });
  assert.deepEqual(pickKey(null, false, []), { key: null });
  assert.deepEqual(
    pickKey(null, false, [{ key: 'bad', source: 'a', refused: true }, { key: 'ok', source: 'b', refused: false }]),
    { key: 'ok', sharedFrom: 'b' },
  );
});

test('firstWorking: a viewer with no grant is checked; a grant is not hidden by a dead or full own sign-in', async () => {
  const none = await firstWorking([], 'janik', async (source) => ({ ok: source === 'janik' }));
  assert.equal(none.source, 'janik');
  assert.equal(none.shared, false);
  assert.deepEqual(none.hits, []);

  const seen: (string | null | undefined)[] = [];
  const onlyShared = await firstWorking([{ source: 'tim' }], 'janik', async (source) => {
    seen.push(source);
    return { ok: true, usage: [{ pct: 10 }] };
  });
  assert.deepEqual(seen, ['tim']);
  assert.equal(onlyShared.source, 'tim');
  assert.equal(onlyShared.shared, true);

  const ownDead = await firstWorking([{ source: 'janik' }, { source: 'tim' }], 'janik', async (source) => (
    source === 'janik' ? { ok: false } : { ok: true, usage: [{ pct: 40 }] }
  ));
  assert.equal(ownDead.source, 'tim');
  assert.equal(ownDead.shared, true);

  const soon = Date.now() + 3_600_000;
  const ownFull = await firstWorking([{ source: 'janik' }, { source: 'tim' }], 'janik', async (source) => (
    source === 'janik' ? { ok: true, usage: [{ pct: 100, resetsAt: soon }] } : { ok: true, usage: [{ pct: 10 }] }
  ));
  assert.equal(ownFull.source, 'tim');
  assert.deepEqual(ownFull.hits.map((h) => h.person), ['janik']);

  const allFull = await firstWorking([{ source: 'janik' }, { source: 'tim' }], 'janik', async () => ({ ok: true, usage: [{ pct: 100, resetsAt: soon }] }));
  assert.equal(allFull.source, 'janik');
  assert.equal(allFull.shared, false);
  assert.deepEqual(allFull.hits.map((h) => h.person), ['tim']);

  const allFail = await firstWorking([{ source: 'janik' }, { source: 'tim' }], 'janik', async (source) => ({ ok: false, out: source }));
  assert.equal(allFail.source, 'janik');
  assert.equal(allFail.result.ok, false);
  assert.deepEqual(allFail.hits, []);
});

test('fallbackUsage preserves recent non-expired windows when live usage is empty', async () => {
  const { fallbackUsage, USAGE_FALLBACK_MS, mapLimit } = await import('./providers.ts');
  const now = 1_700_000_000_000;
  const fresh = { group: 'Gemini', window: '5h' as const, pct: 35, resetsAt: now + 3_600_000 };
  const expired = { group: 'Gemini', window: 'week' as const, pct: 100, resetsAt: now - 1_000 };
  assert.deepEqual(fallbackUsage([], { at: now - 30_000, usage: [fresh, expired] }, now), [fresh]);
  assert.deepEqual(fallbackUsage([], { at: now - USAGE_FALLBACK_MS - 1, usage: [fresh] }, now), []);
  const live = [{ group: 'Gemini', window: '5h' as const, pct: 40, resetsAt: now + 3_600_000 }];
  assert.deepEqual(fallbackUsage(live, { at: now - 10_000, usage: [fresh] }, now), live);

  let active = 0;
  let peak = 0;
  const out = await mapLimit([1, 2, 3, 4, 5, 6], 2, async (n) => {
    active++;
    peak = Math.max(peak, active);
    await new Promise<void>((r) => queueMicrotask(r));
    active--;
    return n * 10;
  });
  assert.deepEqual(out, [10, 20, 30, 40, 50, 60]);
  assert.ok(peak <= 2);
});
