import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatEvent } from './api.ts';
import { toItems, type Item } from './chatitems.ts';
import { toolItem } from './toolitem.ts';

let n = 0;
const ev = (e: Record<string, unknown>): ChatEvent => ({ id: `e${++n}`, at: n, ...e }) as ChatEvent;
const user = (text: string) => ev({ kind: 'user', text, by: 'person', mode: 'continue' });
const said = (text: string) => ev({ kind: 'assistant', text });
const tool = (name: string) => ev({ kind: 'tool', name, summary: name, input: '{}', ...toolItem({ name, input: '{}' }) });
const ask = (extra: Record<string, unknown> = {}) => ev({ kind: 'ask', question: 'Which model?', options: [{ label: 'A' }], links: [], commands: [], ...extra });
const done = () => ev({ kind: 'done', summary: 'Done.', links: [], nextSteps: [] });
const orch = () => ev({ kind: 'orchestrator', action: 'escalate', text: '', reason: 'needs Tim' });

/** The agent texts the chat shows, in order, whole. */
const texts = (items: Item[]) => items.flatMap((it) => (it.type === 'event' && it.ev.kind === 'assistant' ? [it.ev.text] : []));

const LONG = `Sorry, here it is again.\n\n**How Hetzner does it**\n- KVM on big hosts\n- Own root per VM\n\n| Packing | Per host | Cost |\n|---|---|---|\n| 1:1 | 7 | ~€14 |\n| 2× | ~15 | ~€6.5 |\n\n1. Pilot\n2. Cloud\n3. Plan only\n\n${'More words. '.repeat(60)}`;

test('every agent text shows in full: before a tool, before a card, after a card, short and long', () => {
  const before = said('Research is done. Now I write the page.');
  const beforeCard = said(LONG);
  const shortAfter = said('Please choose on the card.');
  const longAfter = said(LONG);
  const afterDone = said('Merged and live.');
  const items = toItems([user('How?'), before, tool('Bash'), tool('Read'), beforeCard, ask(), shortAfter, longAfter, done(), afterDone]);
  assert.deepEqual(texts(items), [before, beforeCard, shortAfter, longAfter, afterDone].map((e) => (e as { text: string }).text));
  // As plain rows, never folded away.
  for (const it of items) assert.ok(it.type === 'event' || it.type === 'tools');
});

test('text right after a card (with or without the orchestrator between) is not dropped', () => {
  const a = said('Please choose the hosting model on the card.');
  const b = said('x'.repeat(401));
  assert.equal(texts(toItems([user('Go'), ask(), a])).length, 1);
  assert.equal(texts(toItems([user('Go'), ask(), orch(), a])).length, 1);
  assert.equal(texts(toItems([user('Go'), done(), b])).length, 1);
});

test('tool runs group into one line; plan bookkeeping and rewound events stay out', () => {
  const items = toItems([user('Go'), tool('Bash'), tool('TodoWrite'), tool('Read'), said('Found it.'), tool('Edit'), ev({ kind: 'assistant', text: 'old', hidden: 'rewound' })]);
  assert.deepEqual(items.map((it) => (it.type === 'tools' ? `tools:${it.tools.map((t) => (t.kind === 'tool' ? t.name : '')).join(',')}` : it.ev.kind)), ['user', 'tools:Bash,Read', 'assistant', 'tools:Edit']);
});

test('an answered card stays right above the reply that answered it, the agent text after it still shows', () => {
  const card = ask({ answered: true });
  const after = said('Please choose on the card.');
  const reply = user('A');
  const items = toItems([user('Go'), card, after, reply]);
  assert.deepEqual(items.map((it) => (it.type === 'event' ? it.ev.id : 'tools')), [items[0].type === 'event' ? items[0].ev.id : '', after.id, card.id, reply.id]);
});
