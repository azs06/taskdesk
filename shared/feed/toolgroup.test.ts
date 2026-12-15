import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { groupKind, groupPhrases, groupText, stepLabel, KIND_WORDS, MORE_KEY, SOURCE_KEY, type GroupStep } from './toolgroup.ts';
import { translate } from '../../web/i18n.ts';

const en = (key: string, vars?: Record<string, string | number>) => translate('en', key, vars);
const de = (key: string, vars?: Record<string, string | number>) => translate('de', key, vars);

test('every case of toolgroup.cases.json', () => {
  const { cases } = JSON.parse(readFileSync(new URL('./toolgroup.cases.json', import.meta.url), 'utf8')) as { cases: { name: string; steps: GroupStep[]; en: string }[] };
  assert.ok(cases.length >= 10);
  for (const c of cases) assert.equal(groupText(c.steps, en, 'en'), c.en, c.name);
});

test('German keeps its nouns and has every phrase', () => {
  const steps: GroupStep[] = [{ act: 'read', labelKey: 'Read {file}' }, { act: 'read', labelKey: 'Read {file}' }, { act: 'command', labelKey: 'Ran {command}' }, { act: 'agent' }];
  assert.equal(groupText(steps, de, 'de'), '2 Dateien gelesen, Befehl ausgeführt und 1 mehr');
  for (const [one, many] of Object.values(KIND_WORDS)) {
    assert.notEqual(de(one), one, one);
    assert.notEqual(de(many, { n: 2 }), many.replace('{n}', '2'), many);
  }
  assert.notEqual(de(MORE_KEY, { list: 'x', n: 2 }), 'x and 2 more');
  assert.equal(de(SOURCE_KEY, { name: 'Linear' }), 'Linear genutzt');
});

test('groupKind: the act, finer for edits, the web and the browser', () => {
  assert.equal(groupKind({ act: 'edit', labelKey: 'Created {file}' }), 'create');
  assert.equal(groupKind({ act: 'edit', labelKey: 'Deleted {file}' }), 'edit');
  assert.equal(groupKind({ act: 'web', labelKey: 'Opened {host}' }), 'open');
  assert.equal(groupKind({ act: 'computer', labelKey: 'Opened {app}' }), 'computer', 'opening an app is not a page');
  assert.equal(groupKind({ act: 'tool', source: { name: 'Slack' } }), 'src:Slack');
  assert.equal(groupKind({ act: 'browser', source: { name: 'Chrome' }, labelKey: 'Scrolled' }), 'browser', 'a browser tool counts as the browser, not its server');
});

test('groupPhrases: the two kinds with the most steps (ties by order), the rest counted', () => {
  const p = groupPhrases([{ act: 'read' }, { act: 'tool' }, { act: 'tool' }, { act: 'plan' }, { act: 'command' }]);
  assert.deepEqual(p.parts.map((x) => x.key), ['Used {n} tools', 'Ran a command']);
  assert.equal(p.more, 2);
  assert.deepEqual(groupPhrases([]), { parts: [], more: 0 });
});

test('stepLabel: the key in the language, a label inside a label, old events', () => {
  assert.equal(stepLabel({ labelKey: 'Read {file}', labelVars: { file: 'a.ts' } }, en), 'Read a.ts');
  assert.equal(stepLabel({ labelKey: 'Read {file}', labelVars: { file: 'a.ts' } }, de), 'a.ts gelesen');
  const sub = { labelKey: '{sub} and {n} more steps', labelVars: { n: '2' }, labelSub: { key: 'Clicked “{target}”', vars: { target: 'Save' } } };
  assert.equal(stepLabel(sub, en), 'Clicked “Save” and 2 more steps');
  assert.equal(stepLabel(sub, de), '„Save“ geklickt und 2 weitere Schritte');
  assert.equal(stepLabel({ label: 'Ran ls', summary: 'ls' }, en), 'Ran ls');
  assert.equal(stepLabel({ summary: 'ls', name: 'Bash' }, en), 'ls');
  assert.equal(stepLabel({ name: 'Bash' }, en), 'Bash');
});
