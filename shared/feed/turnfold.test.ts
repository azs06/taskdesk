import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { CHAT_STEPS, FOLD_KEYS, SUBSTANTIVE_CHARS, chatStepsMode, chatStepsOf, filesChangedLabel, foldLabel, foldTurns, substantive, toneWarns, turnEditedFiles, turnTime, type ChatSteps, type FoldRow } from './turnfold.ts';
import { foldItems, toItems } from '../../web/chatitems.ts';
import { rowOf, firstId } from '../../web/chatwindow.ts';
import { newMarkIndex } from '../../web/newmark.ts';
import { DE } from '../../web/i18n/de.ts';
import type { ChatEvent } from '../../web/api.ts';

const en = (k: string, v?: Record<string, string | number>) => k.replace(/\{(\w+)\}/g, (m, x: string) => (v && x in v ? String(v[x]) : m));

test('turnfold.cases.json: every case reads as the case says', () => {
  const { cases } = JSON.parse(readFileSync(new URL('./turnfold.cases.json', import.meta.url), 'utf8')) as { cases: { name: string; mode: ChatSteps; live?: boolean; liveSince?: number; rows: FoldRow[]; want: string[] }[] };
  assert.ok(cases.length >= 25);
  for (const c of cases) {
    const got = foldTurns(c.rows, { mode: c.mode, live: c.live, liveSince: c.liveSince }).map((x) => (x.type === 'row' ? c.rows[x.i].id : `[${foldLabel(x, en)}: ${x.rows.map((i) => c.rows[i].id).join(' ')}]`));
    assert.deepEqual(got, c.want, c.name);
  }
});

test('turnfold.cases.json substantive: which agent texts stay visible on the way', () => {
  const { substantive: list } = JSON.parse(readFileSync(new URL('./turnfold.cases.json', import.meta.url), 'utf8')) as { substantive: { name: string; text: string; want: boolean }[] };
  assert.ok(list.length >= 20);
  for (const c of list) assert.equal(substantive(c.text), c.want, c.name);
  assert.equal(substantive(undefined), false);
  assert.equal(substantive(null), false);
});

test('turnfold.cases.json toneWarns: which notice tones warn', () => {
  const { toneWarns: list } = JSON.parse(readFileSync(new URL('./turnfold.cases.json', import.meta.url), 'utf8')) as { toneWarns: { name: string; tone: string; want: boolean }[] };
  assert.ok(list.length >= 4);
  for (const c of list) assert.equal(toneWarns(c.tone), c.want, c.name);
  assert.equal(toneWarns(undefined), false);
  assert.equal(toneWarns(null), false);
});

test('turnEditedFiles: deduplicates edited paths per finished turn and skips running turns', () => {
  const rows: FoldRow[] = [
    { id: 'u1', kind: 'user', at: 1000, by: 'person' },
    { id: 't1', kind: 'tools', at: 2000, end: 3000, files: ['a.ts', 'b.ts', 'a.ts'] },
    { id: 'a1', kind: 'assistant', at: 4000, text: 'Done.' },
    { id: 'u2', kind: 'user', at: 5000, by: 'person' },
    { id: 't2', kind: 'tools', at: 6000, end: 7000, files: ['c.ts'] },
  ];
  const finished = turnEditedFiles(rows);
  assert.deepEqual([...finished.entries()], [[2, ['a.ts', 'b.ts']], [4, ['c.ts']]]);
  const live = turnEditedFiles(rows, { live: true });
  assert.deepEqual([...live.entries()], [[2, ['a.ts', 'b.ts']]]);
  assert.equal(filesChangedLabel(1, en), '1 file changed');
  assert.equal(filesChangedLabel(3, en), '3 files changed');
});

test('fuzz: substantive texts never fold away, narration on the way always folds, nothing else changes', () => {
  const pieces = ['Checking the tests.', 'Ich prüfe das.', 'Pushing now.', '- one', '- two', '1. first', '## Heading', '```', '| a | b |', '|---|---|', '> quote', '[link](https://example.com)', 'https://example.com', '', 'A longer sentence that explains what the agent found in the logs and why it matters.', 'ä', '🙂'];
  let seed = 11;
  const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % n);
  const text = () => Array.from({ length: 1 + rnd(6) }, () => pieces[rnd(pieces.length)]).join(rnd(3) ? ' ' : rnd(2) ? '\n' : '\n\n');
  const kinds = ['user', 'assistant', 'assistant', 'assistant', 'tools', 'tool', 'command', 'orchestrator', 'ask', 'done', 'error', 'compact', 'activity', 'status'];
  for (let run = 0; run < 500; run++) {
    const rows: FoldRow[] = Array.from({ length: rnd(30) }, (_, i) => {
      const kind = kinds[rnd(kinds.length)];
      return { id: `r${i}`, kind, at: 1000 * i, by: 'person', ...(kind === 'assistant' ? { text: text() } : {}), ...(kind === 'activity' && rnd(3) === 0 ? { act: 'stop' } : {}) };
    });
    const bare = rows.map((r) => (r.kind === 'assistant' ? { ...r, text: undefined } : r)); // the rule before: no text read
    for (const mode of ['fold', 'hide'] as ChatSteps[]) {
      const live = rnd(3) === 0;
      const out = foldTurns(rows, { mode, live });
      const shown = new Set(out.flatMap((x) => (x.type === 'row' ? [x.i] : [])));
      const held = new Set(out.flatMap((x) => (x.type === 'fold' ? x.rows : [])));
      // A substantive agent text always shows on its own row (finished or running turn).
      rows.forEach((r, i) => r.kind === 'assistant' && substantive(r.text) && assert.ok(shown.has(i), `run ${run} ${mode}: substantive ${r.id} shows`));
      // The old rule (no texts) shows a subset of the new one: keeping texts never hides another row.
      const before = foldTurns(bare, { mode, live });
      for (const x of before) if (x.type === 'row') assert.ok(shown.has(x.i), `run ${run} ${mode}: ${rows[x.i].id} still shows`);
      // Every row once, in fold mode.
      if (mode === 'fold') assert.equal(shown.size + held.size, rows.length, `run ${run}: every row once`);
      // A text that is not substantive and differs only in its text folds exactly where the old rule folded it.
      for (const x of before) if (x.type === 'fold') for (const i of x.rows) if (rows[i].kind === 'assistant' && !substantive(rows[i].text)) assert.ok(held.has(i) || mode === 'hide', `run ${run}: narration ${rows[i].id} folds`);
    }
  }
  assert.equal(SUBSTANTIVE_CHARS, 200);
});

test('every row shows once: folded or not, nothing is lost or doubled', () => {
  const kinds = ['user', 'assistant', 'tools', 'tool', 'command', 'orchestrator', 'ask', 'done', 'error', 'compact', 'activity', 'status'];
  let seed = 7;
  const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % n);
  for (let run = 0; run < 300; run++) {
    const rows: FoldRow[] = Array.from({ length: rnd(30) }, (_, i) => ({ id: `r${i}`, kind: kinds[rnd(kinds.length)], at: 1000 * i, ...(rnd(5) === 0 ? { act: 'stop' } : {}), ...(rnd(4) === 0 ? { queued: true } : {}), by: 'person' }));
    for (const mode of ['fold', 'all'] as ChatSteps[]) {
      const out = foldTurns(rows, { mode, live: rnd(2) === 0, liveSince: rnd(2) ? 1000 * rnd(30) : null });
      const ids = out.flatMap((x) => (x.type === 'row' ? [x.i] : x.rows)).sort((a, b) => a - b);
      assert.deepEqual(ids, rows.map((_, i) => i), `run ${run} ${mode}`);
      for (const x of out) if (x.type === 'fold') assert.ok(x.rows.length > 0 && (x.ms === null || x.ms >= 0));
    }
    for (const live of [false, true]) {
      const hidden = foldTurns(rows, { mode: 'hide', live });
      assert.ok(hidden.every((x) => x.type === 'row' && !['tools', 'tool', 'command', 'orchestrator'].includes(rows[x.i].kind)), `run ${run}: no step line`);
      // Hide steps never drops the person's messages, cards or errors.
      const kept = new Set(hidden.map((x) => (x.type === 'row' ? x.i : -1)));
      rows.forEach((r, i) => ['user', 'ask', 'done', 'error'].includes(r.kind) && assert.ok(kept.has(i), `run ${run}: ${r.kind} ${r.id} stays`));
    }
  }
});

test('the mode: the person\'s choice wins, else Hide steps only when Developer is off', () => {
  assert.equal(chatStepsMode(null, undefined), 'fold', 'unknown: the developer default');
  assert.equal(chatStepsMode(null, true), 'fold');
  assert.equal(chatStepsMode(null, false), 'hide');
  assert.equal(chatStepsMode('all', false), 'all', 'an explicit choice wins');
  assert.equal(chatStepsMode('hide', true), 'hide');
  assert.equal(chatStepsMode('nonsense', false), 'hide');
  assert.equal(chatStepsOf('fold'), 'fold');
  assert.equal(chatStepsOf(''), null);
  assert.deepEqual(CHAT_STEPS.map((c) => c.id), ['fold', 'all', 'hide']);
});

test('turnTime: seconds, minutes, hours; never 0s', () => {
  assert.deepEqual([0, 400, 45_000, 60_000, 123_000, 3_600_000, 3_720_000, 7_260_000].map(turnTime), ['1s', '1s', '45s', '1m', '2m 3s', '1h', '1h 2m', '2h 1m']);
  assert.equal(foldLabel({ ms: 61_000, stopped: true }, en), 'Stopped after 1m 1s');
  assert.equal(foldLabel({ ms: null, stopped: false }, en), 'Worked');
  assert.equal(foldLabel({ ms: null, stopped: true }, en), 'Stopped');
});

test('foldItems on real events: tool runs, the final answer, cards, the person\'s messages', () => {
  const ev = (o: Record<string, unknown>) => o as unknown as ChatEvent;
  const events = [
    ev({ id: 'u1', at: 1000, kind: 'user', text: 'Fix it', by: 'person', mode: 'continue' }),
    ev({ id: 'a1', at: 2000, kind: 'assistant', text: 'Looking.' }),
    ev({ id: 't1', at: 3000, kind: 'tool', name: 'Read', summary: '', input: '{}' , result: 'x' }),
    ev({ id: 't2', at: 4000, kind: 'tool', name: 'Bash', summary: '', input: '{}', result: 'x' }),
    ev({ id: 'o1', at: 5000, kind: 'orchestrator', action: 'continue', text: 'Go on.' }),
    ev({ id: 'a2', at: 6000, kind: 'assistant', text: 'Fixed.' }),
    ev({ id: 'd1', at: 64_000, kind: 'done', summary: 'Fixed', links: [] }),
    ev({ id: 'u2', at: 70_000, kind: 'user', text: 'Thanks', by: 'person', mode: 'continue' }),
  ];
  const items = toItems(events);
  const folded = foldItems(items, { mode: 'fold' });
  assert.deepEqual(folded.map((x) => (x.type === 'turn' ? `turn:${x.items.length}` : x.type === 'event' ? x.ev.id : x.id)), ['u1', 'turn:2', 'a2', 'd1', 'u2'], 'the text before the card stays, the texts on the way fold with the steps (the orchestrator note joins the step group)');
  const turn = folded[1];
  assert.ok(turn.type === 'turn' && turn.ms === 63_000);
  assert.equal(rowOf(folded, 't2'), 1, 'a step inside the fold is found (scroll to it)');
  assert.equal(rowOf(folded, 'd1'), 3);
  assert.equal(firstId(folded.slice(1)), 'a1');
  assert.equal(newMarkIndex(folded, 1500), 1, 'the New divider goes above the fold');
  assert.equal(foldItems(items, { mode: 'all' }), items, 'Show all steps: the same items');
  assert.deepEqual(foldItems(items, { mode: 'hide' }).map((x) => (x.type === 'event' ? x.ev.id : x.id)), ['u1', 'a2', 'd1', 'u2'], 'Hide steps: the text before the card and the card, no texts on the way');
  assert.equal(foldItems(items, { mode: 'fold', live: true }).length, 5, 'only the newest turn runs: the one before still folds');
  assert.equal(foldItems(items, { mode: 'fold', live: true, liveSince: 1500 }).length, 6, 'the running turn started before the steps: nothing folds');
});

test('every fold word has German on the web, iOS and Android', () => {
  const phone = (dir: string, prefix: string) => Object.assign({}, ...readdirSync(new URL(`../../${dir}`, import.meta.url)).filter((f) => f.startsWith(prefix)).map((f) => JSON.parse(readFileSync(new URL(`../../${dir}/${f}`, import.meta.url), 'utf8')))) as Record<string, string>;
  const dicts: [string, Record<string, string>][] = [['web', DE], ['ios', phone('ios/Taskdesk/i18n', 'i18n-de-')], ['android', phone('android/app/src/main/assets/i18n', 'de-')]];
  for (const k of FOLD_KEYS) for (const [where, d] of dicts) {
    assert.ok(d[k], `${where}: German for ${k}`);
    assert.equal(d[k], DE[k], `${where}: the web's German for ${k}`);
  }
});
