// The working line and the step list as the apps show them (shared/feed/workline.cases.json, run by the phone apps too).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { LABEL_MAX, NOW_KEYS, TOOL_LABEL_KEYS, nowItem } from '../items/toolitem.ts';
import { stepLabel } from './toolgroup.ts';
import { planHead, showPlan, stepText, type PlanItem } from './plan.ts';
import { DE } from '../../web/i18n/de.ts';

const fill = (k: string, v?: Record<string, unknown>) => k.replace(/\{(\w+)\}/g, (m, x: string) => (v && x in v ? String(v[x]) : m));
const en = (k: string, v?: Record<string, unknown>) => fill(k, v);
const de = (k: string, v?: Record<string, unknown>) => fill(DE[k] ?? k, v);
type Now = { text: string; key?: string; vars?: Record<string, string>; sub?: { key: string; vars?: Record<string, string> } };
const show = (n: Now, tr: typeof en) => (n.key ? stepLabel({ labelKey: n.key, labelVars: n.vars, labelSub: n.sub }, tr) : n.text);
const cases = JSON.parse(readFileSync(new URL('./workline.cases.json', import.meta.url), 'utf8')) as {
  now: { name: string; now: Now; en: string; de: string }[];
  plan: { name: string; plan: PlanItem[] | null; show: boolean; head: { done: number; of: number; index: number } | null; text: string[] }[];
};

test('workline.cases.json: the working line in English and German', () => {
  assert.ok(cases.now.length >= 10);
  for (const c of cases.now) {
    assert.equal(show(c.now, en), c.en, c.name);
    assert.equal(show(c.now, de), c.de, c.name);
    if (c.now.key) assert.equal(c.now.text, c.en, `${c.name}: the server's English text is the key filled in`);
  }
});

test('workline.cases.json: the step list', () => {
  assert.ok(cases.plan.length >= 5);
  for (const c of cases.plan) {
    assert.equal(showPlan(c.plan), c.show, c.name);
    assert.deepEqual(c.plan?.length ? (({ done, of, index }) => ({ done, of, index }))(planHead(c.plan)) : null, c.head, c.name);
    assert.deepEqual(c.plan?.map(stepText) ?? [], c.text, c.name);
  }
});

test('every present-tense key maps a label key, keeps its vars and has German on the web, iOS and Android', () => {
  const phone = (dir: string, prefix: string) => Object.assign({}, ...readdirSync(new URL(`../../${dir}`, import.meta.url)).filter((f) => f.startsWith(prefix)).map((f) => JSON.parse(readFileSync(new URL(`../../${dir}/${f}`, import.meta.url), 'utf8')))) as Record<string, string>;
  const vars = (k: string) => [...k.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
  for (const [past, now] of Object.entries(NOW_KEYS)) {
    assert.ok((TOOL_LABEL_KEYS as readonly string[]).includes(past), past);
    assert.equal(vars(now), vars(past), `${past} → ${now}`);
  }
  for (const [where, dict] of [['web', DE], ['ios', phone('ios/Taskdesk/i18n', 'i18n-de-')], ['android', phone('android/app/src/main/assets/i18n', 'de-')]] as const)
    for (const k of Object.values(NOW_KEYS)) {
      assert.ok(k in dict, `${where}: ${k}`);
      assert.equal(dict[k], DE[k], `${where}: the web's German for ${k}`);
      assert.equal(vars(DE[k]), vars(k), `German of ${k} keeps its vars`);
    }
});

test('fuzz: nowItem never throws, never shows JSON, stays short and always has a known key', () => {
  let seed = 11;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
  const names = ['Bash', 'Read', 'Edit', 'Write', 'MultiEdit', 'Grep', 'Glob', 'WebSearch', 'WebFetch', 'Agent', 'Task', 'Skill', 'mcp__linear__get', 'mcp__browser__click', 'mcp__cua_mac__type_text', 'TodoWrite', 'x', ''];
  const vals = ['', ' ', 'a'.repeat(500), '{"a":1}', '/home/u/x.ts', 'cd /w && ls', '👩‍💻'.repeat(80), null, 3, [], {}, { a: [1, { b: 2 }] }];
  const keys = new Set<string>([...TOOL_LABEL_KEYS, ...Object.values(NOW_KEYS)]);
  for (let i = 0; i < 4000; i++) {
    const input: Record<string, unknown> = {};
    for (const k of ['command', 'file_path', 'path', 'pattern', 'query', 'url', 'description', 'prompt', 'uid', 'text', 'skill']) if (rnd() < 0.3) input[k] = pick(vals);
    const name = pick(names);
    const raw = pick([JSON.stringify(input), JSON.stringify(input).slice(0, 7), 'not json', undefined]);
    const n = nowItem({ name, input: raw });
    assert.ok(keys.has(n.key), `${name} ${raw}: ${n.key}`);
    assert.ok(Array.from(n.text).length <= LABEL_MAX, n.text);
    assert.ok(!/^[[{]"/.test(n.text), n.text);
    assert.ok(n.text.trim().length > 0, `${name}: empty`);
  }
});
