// The chat's type scale (.claude/rules/chat-steps.md): one body size for messages and every quiet line (steps, notes,
// activity, the working line, a compaction), one small size for meta (times, token counts), tokens only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const css = [readFileSync(new URL('./styles.css', import.meta.url), 'utf8'), ...readdirSync(new URL('./css', import.meta.url)).filter((f) => f.endsWith('.css')).map((f) => readFileSync(new URL(`./css/${f}`, import.meta.url), 'utf8'))].join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
/** The font size the rule for exactly this selector sets (the last one wins), or undefined. */
const size = (sel: string) => {
  let out: string | undefined;
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sels = m[1].split(',').map((s) => s.trim());
    const fs = /font-size:\s*([^;]+);/.exec(m[2]);
    if (fs && sels.includes(sel)) out = fs[1].trim();
  }
  return out;
};

test('every quiet line of the chat has the body size, on the phone layout too', () => {
  for (const sel of ['.act-row', '.working', '.note-row', '.trow-line', '.tgroup-line']) assert.equal(size(sel), 'var(--fs-md)', sel);
  for (const sel of ['.phone .act-row', '.phone .working', '.phone .note-row', '.phone .trow-line', '.phone .tgroup-line']) assert.equal(size(sel), 'var(--fs-base)', sel);
});

test('meta is small: an activity time, a compaction\'s token counts', () => {
  assert.equal(size('.act-time'), 'var(--fs-xs)');
  assert.equal(size('.trow.compact .trow-sum'), 'var(--fs-xs)');
});

test('a slash command\'s output uses the size tokens, no raw pixels', () => {
  assert.equal(size('.slash-out-name'), 'var(--fs-xs)');
  assert.equal(size('.slash-out pre'), 'var(--fs-sm)');
});
