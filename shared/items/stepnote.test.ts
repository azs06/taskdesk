import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { CMD_MAX, STEP_NOTE_KEYS, stepNote, tokens, type StepNote } from './stepnote.ts';
import { KIND_WORDS } from '../feed/toolgroup.ts';
import { toItems } from '../../web/chatitems.ts';
import { translate } from '../../web/i18n.ts';
import { DE } from '../../web/i18n/de.ts';
import type { ChatEvent } from '../../web/api.ts';

type Case = { name: string; ev: Record<string, unknown> & { kind: string }; item: StepNote; en: string; de: string };
const cases = (JSON.parse(readFileSync(new URL('./stepnote.cases.json', import.meta.url), 'utf8')) as { cases: Case[] }).cases;
const line = (lang: string, it: StepNote) => {
  const t = (k: string, v?: Record<string, string>) => translate(lang as 'en' | 'de', k, v);
  const l = t(it.labelKey, it.labelVars);
  return it.sizeKey ? `${l} · ${t(it.sizeKey, it.sizeVars)}` : l;
};

test('stepnote.cases.json: the item of each row, and the line in English and German', () => {
  assert.ok(cases.length >= 10);
  for (const c of cases) {
    assert.deepEqual(stepNote(c.ev), c.item, c.name);
    assert.equal(line('en', c.item), c.en, c.name);
    assert.equal(line('de', c.item), c.de, c.name);
  }
});

test('every key has German on the web, iOS and Android, with the same placeholders', () => {
  const marks = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
  const phone = (dir: string, prefix: string) => Object.assign({}, ...readdirSync(new URL(`../../${dir}`, import.meta.url)).filter((f) => f.startsWith(prefix)).map((f) => JSON.parse(readFileSync(new URL(`../../${dir}/${f}`, import.meta.url), 'utf8')))) as Record<string, string>;
  const dicts: [string, Record<string, string>][] = [['web', DE], ['ios', phone('ios/Taskdesk/i18n', 'i18n-de-')], ['android', phone('android/app/src/main/assets/i18n', 'de-')]];
  for (const [where, dict] of dicts)
    for (const k of [...STEP_NOTE_KEYS, ...KIND_WORDS.orchestrator]) {
      assert.ok(k in dict, `${where}: ${k}`);
      assert.equal(marks(dict[k]), marks(k), `${where}: ${k}`);
    }
});

test('fuzz: never throws, a known key, vars are strings, the command cut without half an emoji', () => {
  let seed = 7;
  const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % n);
  const vals: unknown[] = [undefined, null, '', ' ', 'x', '🙂'.repeat(70), 'a\nb', 0, -1, NaN, Infinity, 999, 1_000_000, 12_345_678, {}, [], 'mac', 'manual', 'auto', 'continue', 'answer', 'escalate'];
  const pick = () => vals[rnd(vals.length)];
  for (let run = 0; run < 3000; run++) {
    const kind = ['orchestrator', 'command', 'compact', 'tool'][rnd(4)];
    const ev = { kind, action: pick(), label: pick(), command: pick(), where: pick(), approvedBy: pick(), trigger: pick(), before: pick(), after: pick() } as Parameters<typeof stepNote>[0];
    const it = stepNote(ev);
    if (kind === 'tool') { assert.equal(it, undefined); continue; }
    assert.ok(it && STEP_NOTE_KEYS.includes(it.labelKey), JSON.stringify(ev));
    if (it.sizeKey) assert.ok(STEP_NOTE_KEYS.includes(it.sizeKey));
    for (const v of [...Object.values(it.labelVars ?? {}), ...Object.values(it.sizeVars ?? {})]) {
      assert.equal(typeof v, 'string');
      assert.ok(!/[\ud800-\udbff]$/.test(v) && !/^[\udc00-\udfff]/.test(v), 'no half emoji');
      assert.doesNotMatch(v, /NaN|Infinity|undefined|null|\[object/);
    }
    if (it.labelVars?.command) assert.ok(it.labelVars.command.length <= CMD_MAX);
    assert.equal(typeof line('de', it), 'string');
  }
  assert.equal(tokens(999), '1k');
  assert.equal(tokens(1_000_000), '1.0M');
});

test('orchestrator notes and commands join the step group; the setup session leaves the notes out', () => {
  const evs = [
    { id: 'u', at: 1, kind: 'user', text: 'go', by: 'person', mode: 'wait' },
    { id: 't', at: 2, kind: 'tool', name: 'Read', summary: '', input: '{}', result: '' },
    { id: 'o', at: 3, kind: 'orchestrator', action: 'continue', text: 'go on' },
    { id: 'c', at: 4, kind: 'command', label: 'x', command: 'x', exitCode: 0 },
    { id: 'a', at: 5, kind: 'assistant', text: 'done' },
  ] as ChatEvent[];
  const shape = (s?: boolean) => toItems(evs, { setupSession: s }).map((i) => (i.type === 'tools' ? i.tools.map((t) => t.id).join('+') : i.ev.id));
  assert.deepEqual(shape(), ['u', 't+o+c', 'a']);
  assert.deepEqual(shape(true), ['u', 't+c', 'a']);
});
