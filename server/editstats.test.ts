import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LINE_DIFF_CELLS, codexChangeStats, diffStats, editStats, lineDiff } from './editstats.ts';

test('lineDiff counts whole texts as git does, also with changes in several places', () => {
  assert.deepEqual(lineDiff('a\nb\nc\nd\ne\n', 'a\nB\nc\nd\nE\n'), { added: 2, removed: 2 }, 'two places, the lines between stay');
  assert.deepEqual(editStats('a\nb\nc\nd\ne\n', 'a\nB\nc\nd\nE\n'), { added: 4, removed: 4 }, 'editStats would count the middle');
  assert.deepEqual(lineDiff('', 'x\ny\n'), { added: 2, removed: 0 });
  assert.deepEqual(lineDiff('x\ny', ''), { added: 0, removed: 2 });
  assert.deepEqual(lineDiff('same\n', 'same\n'), { added: 0, removed: 0 });
  assert.deepEqual(lineDiff('a\nb\nc', 'c\nb\na'), { added: 2, removed: 2 });
  assert.deepEqual(lineDiff(undefined, null), { added: 0, removed: 0 });
});

test('lineDiff past the cap counts the changed middle as all new, quickly', () => {
  const n = Math.ceil(Math.sqrt(LINE_DIFF_CELLS)) + 10;
  const a = Array.from({ length: n }, (_, i) => `a${i}`).join('\n');
  const b = Array.from({ length: n }, (_, i) => `b${i}`).join('\n');
  const t = Date.now();
  assert.deepEqual(lineDiff(`h\n${a}\nt`, `h\n${b}\nt`), { added: n, removed: n });
  assert.ok(Date.now() - t < 1000);
});

test("diffStats: an ACP call's diffs (a new file has no oldText); none: null", () => {
  assert.deepEqual(diffStats([{ type: 'diff', path: '/w/a', oldText: 'x\ny\n', newText: 'x\nz\n' }, { type: 'diff', path: '/w/b', newText: '1\n2\n3\n' }, { type: 'content', content: { text: 'ok' } }]), { added: 4, removed: 1 });
  assert.equal(diffStats([{ type: 'content' }]), null);
  assert.equal(diffStats(undefined), null);
  assert.equal(diffStats('diff'), null);
  assert.deepEqual(diffStats([{ type: 'diff', oldText: 'a\n', newText: null }]), { added: 0, removed: 1 }, 'a deleted file');
  assert.deepEqual(diffStats([null, 3, { type: 'diff', newText: '' }]), { added: 0, removed: 0 });
});

test("codexChangeStats reads the script's lines, skipping a login shell's own", () => {
  assert.deepEqual(codexChangeStats(`Welcome\nTDSNAP stat 12 3\nTDSNAP tree ${'a'.repeat(40)}\n`), { added: 12, removed: 3, tree: 'a'.repeat(40) });
  assert.deepEqual(codexChangeStats('TDSNAP stat 0 0\n'), { added: 0, removed: 0 });
  assert.equal(codexChangeStats('TDSNAP nogit\n'), null);
  assert.equal(codexChangeStats(''), null);
  assert.equal(codexChangeStats('TDSNAP stat x 1\nTDSNAP tree nothex'), null);
});

test('fuzz: lineDiff agrees with a plain LCS and never goes below zero', () => {
  let seed = 11;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const text = () => Array.from({ length: Math.floor(rnd() * 12) }, () => 'abc'[Math.floor(rnd() * 3)]).join('\n');
  const lcs = (x: string[], y: string[]) => {
    const d = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0));
    for (let i = 1; i <= x.length; i++) for (let j = 1; j <= y.length; j++) d[i][j] = x[i - 1] === y[j - 1] ? d[i - 1][j - 1] + 1 : Math.max(d[i - 1][j], d[i][j - 1]);
    return d[x.length][y.length];
  };
  for (let i = 0; i < 3000; i++) {
    const a = text();
    const b = text();
    const la = a ? a.split('\n') : [];
    const lb = b ? b.split('\n') : [];
    const same = lcs(la, lb);
    assert.deepEqual(lineDiff(a, b), { added: lb.length - same, removed: la.length - same }, JSON.stringify([a, b]));
    const e = editStats(a, b);
    assert.ok(e.added >= 0 && e.removed >= 0);
  }
});
