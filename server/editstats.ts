// Lines added and removed by an agent's edits, for every engine (the chat's "+12 −3" on a step; pure, tested in
// editstats.test.ts). Claude Code and Taskdesk's loop send the edit's text (toolStats), ACP agents a diff per file
// (diffStats); Codex sends only the paths, so its counts come from git (gitsnap.ts changeStatsScript, codexChangeStats).
import { lineCount } from './agentloop.ts';

/** Lines one edit adds and removes, as git counts them. Agents send a few unchanged lines with old_string to find the
 *  place; those are not changes. A line counts as unchanged when both texts share it whole: at the start up to its
 *  newline, or at the end after one ("a" -> "a\nb" may sit inside a longer line, so it stays -1 +2). */
export function editStats(before: unknown, after: unknown): { added: number; removed: number } {
  // Each line with its newline: "x\ny" -> ["x\n", "y"]; a final newline starts no line (as lineCount).
  const lines = (t: unknown) => (typeof t === 'string' ? t.match(/[^\n]*\n|[^\n]+$/g) ?? [] : []);
  const a = lines(before);
  const b = lines(after);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head] && a[head].endsWith('\n')) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a.length - 1 - tail > 0 && b.length - 1 - tail > 0 && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  return { added: b.length - head - tail, removed: a.length - head - tail };
}

/** Lines added and removed, and the file, for edits: the chat shows "+12 −3" like Claude Code. */
export function toolStats(name: string, input: Record<string, unknown>): { file?: string; added?: number; removed?: number } {
  const file = typeof input.file_path === 'string' ? input.file_path : typeof input.notebook_path === 'string' ? input.notebook_path : undefined;
  if (name === 'Write') return { file, added: lineCount(input.content), removed: 0 };
  if (name === 'Edit') return { file, ...editStats(input.old_string, input.new_string) };
  if (name === 'MultiEdit' && Array.isArray(input.edits)) {
    let added = 0;
    let removed = 0;
    for (const e of input.edits as Record<string, unknown>[]) {
      const n = editStats(e.old_string, e.new_string);
      added += n.added;
      removed += n.removed;
    }
    return { file, added, removed };
  }
  return file ? { file } : {};
}

/** The most cells lineDiff compares (old × new changed lines); past it the changed middle counts as all new. */
export const LINE_DIFF_CELLS = 4_000_000;

/** Lines added and removed between two whole texts, as git counts them: the shared lines at the start and the end, then
 *  the longest common run of lines in the middle (a file's content before and after, with changes in several places;
 *  editStats would count everything between the first and the last change). */
export function lineDiff(before: unknown, after: unknown): { added: number; removed: number } {
  const lines = (t: unknown) => (typeof t === 'string' && t ? t.replace(/\n$/, '').split('\n') : []);
  const a = lines(before);
  const b = lines(after);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const x = a.slice(head, a.length - tail);
  const y = b.slice(head, b.length - tail);
  if (!x.length || !y.length || x.length * y.length > LINE_DIFF_CELLS) return { added: y.length, removed: x.length };
  // The longest common subsequence, one row at a time.
  let prev = new Uint32Array(y.length + 1);
  let cur = new Uint32Array(y.length + 1);
  for (let i = 1; i <= x.length; i++) {
    for (let j = 1; j <= y.length; j++) cur[j] = x[i - 1] === y[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    [prev, cur] = [cur, prev];
  }
  const same = prev[y.length];
  return { added: y.length - same, removed: x.length - same };
}

/** An ACP tool call's diffs (`{type: 'diff', path, oldText, newText}`; no oldText: a new file) as lines added and
 *  removed; null when it carries none. */
export function diffStats(content: unknown): { added: number; removed: number } | null {
  if (!Array.isArray(content)) return null;
  let added = 0;
  let removed = 0;
  let any = false;
  for (const c of content as { type?: unknown; oldText?: unknown; newText?: unknown }[]) {
    if (!c || typeof c !== 'object' || c.type !== 'diff') continue;
    any = true;
    const n = typeof c.oldText === 'string' ? lineDiff(c.oldText, c.newText) : { added: lineCount(c.newText), removed: 0 };
    added += n.added;
    removed += n.removed;
  }
  return any ? { added, removed } : null;
}

/** Codex's file change counted by git (gitsnap.ts changeStatsScript printed `TDSNAP stat <ins> <del>`): null when the
 *  script could not tell (no git, failed). */
export function codexChangeStats(out: string): { added: number; removed: number; tree?: string } | null {
  let stat: { added: number; removed: number } | null = null;
  let tree: string | undefined;
  for (const l of out.split('\n')) {
    const m = /^TDSNAP stat (\d+) (\d+)\s*$/.exec(l);
    if (m) stat = { added: Number(m[1]), removed: Number(m[2]) };
    const t = /^TDSNAP tree ([0-9a-f]{40,64})\s*$/.exec(l);
    if (t) tree = t[1];
  }
  return stat ? { ...stat, ...(tree ? { tree } : {}) } : null;
}
