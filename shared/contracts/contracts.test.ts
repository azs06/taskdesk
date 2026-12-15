// The chat item contract (shared/contracts/chatitem.schema.json): the generated TypeScript, Swift and Kotlin are
// current, the schema keeps to what the generator reads, and the cases the phone apps decode are valid items.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generate, stale } from '../../scripts/gen-contracts.ts';
import { CHAT_ITEM_FIELDS, CHAT_ITEM_REQUIRED, CHAT_ITEM_TYPES, ITEM_STATUS_VALUES } from './chatitem.gen.ts';
import { HEADING_SCALE, headingRatio } from './headings.gen.ts';

test('the generated files are current (run node scripts/gen-contracts.ts after a schema change)', () => {
  assert.deepEqual(stale(), []);
});

test('every item type has a unique type, the base fields and a status', () => {
  assert.equal(new Set(CHAT_ITEM_TYPES).size, CHAT_ITEM_TYPES.length);
  for (const t of CHAT_ITEM_TYPES) {
    for (const k of ['type', 'id', 'at', 'status']) assert.ok(CHAT_ITEM_REQUIRED[t].includes(k), `${t} requires ${k}`);
    for (const k of CHAT_ITEM_REQUIRED[t]) assert.ok(CHAT_ITEM_FIELDS[t].includes(k), `${t}.${k}`);
  }
});

test('the generator refuses a schema it cannot read', () => {
  const bad = { $defs: { ChatItem: { oneOf: [{ $ref: '#/$defs/X' }] }, ItemBase: { properties: { id: { type: 'string' } } }, X: { properties: { type: { const: 'x' } } } } };
  assert.throws(() => generate(bad as never), /must extend ItemBase/);
  const twice = { $defs: { ChatItem: { oneOf: [{ $ref: '#/$defs/A' }, { $ref: '#/$defs/B' }] }, ItemBase: { properties: { id: { type: 'string' } } }, A: { allOf: [{ $ref: '#/$defs/ItemBase' }], properties: { type: { const: 'a' } } }, B: { allOf: [{ $ref: '#/$defs/ItemBase' }], properties: { type: { const: 'a' } } } } };
  assert.throws(() => generate(twice as never), /share a `type`/);
});

test('chatitem.cases.json: the known items are valid, the others read as unknown', () => {
  const { cases } = JSON.parse(readFileSync(new URL('./chatitem.cases.json', import.meta.url), 'utf8')) as { cases: { name: string; item: Record<string, unknown>; reads: string }[] };
  assert.ok(cases.length >= 10);
  for (const c of cases) {
    const t = c.item.type as (typeof CHAT_ITEM_TYPES)[number];
    if (c.reads === 'unknown') {
      assert.ok(!CHAT_ITEM_TYPES.includes(t), c.name);
      continue;
    }
    assert.equal(t, c.reads, c.name);
    for (const k of CHAT_ITEM_REQUIRED[t]) assert.ok(k in c.item, `${c.name}: ${k}`);
    if (!c.name.includes('does not know')) {
      for (const k of Object.keys(c.item)) assert.ok(CHAT_ITEM_FIELDS[t].includes(k), `${c.name}: ${k}`);
      assert.ok(ITEM_STATUS_VALUES.includes(c.item.status as never), c.name);
    }
  }
});

test('heading scale stays close to body (h1 1.286, h2 1.143, h3-h6 1.0, weight 600)', () => {
  assert.equal(headingRatio(1), 1.286);
  assert.equal(headingRatio(2), 1.143);
  for (let l = 3; l <= 6; l++) assert.equal(headingRatio(l), 1);
  assert.equal(HEADING_SCALE.weight, 600);
});
