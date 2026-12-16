// How much of the agent's work the chat shows (the person's setting "Steps in the chat"): a finished turn folds into
// one line "Worked for 2m 3s" (or "Stopped after 1m"), all steps show, or only messages and cards. Pure; the phone
// apps port it (TurnFold.swift, TurnFold.kt) and all three run shared/feed/turnfold.cases.json.
//
// A turn starts at a message of the person (or Taskdesk, a coordinator, another task): every row up to the next one
// belongs to it. A queued message (sent while the agent works, not read yet) and a question on a card start none.
// What folds: tool calls and commands (except a running subagent), orchestrator notes, status lines whose notice `tone`
// is not `warn` or `danger`, the "Stopped" row and the agent's short texts on the way ("Checking the tests."). Texts
// that stay: the final answer (the turn's last agent text, unless the person stopped the agent after it), the last
// agent text immediately before each card (with no step between it and the card) and every substantive text
// (`substantive`: a structured or long answer the agent wrote mid-turn, then went on working). When the server already
// computed `keep` on an item, the fold honors it directly and falls back to the local rule for older events. Cards,
// errors, compaction rows, running subagents, the person's messages and every other row stay where they are; the fold
// line takes the place of the first row it holds. A turn that still runs never folds.
// Hide steps, the quietest: a finished turn shows only the person's messages, its final answer, the texts before cards,
// substantive texts and cards (errors and
// activity rows such as "You stopped the agent" stay); a running turn its texts as they come, never a step line.

/** The setting's values. `fold`: Fold finished turns; `all`: Show all steps; `hide`: Hide steps. */
export type ChatSteps = 'fold' | 'all' | 'hide';
export const CHAT_STEPS: { id: ChatSteps; label: string }[] = [
  { id: 'fold', label: 'Fold finished turns' }, // i18n-ignore (translated at render)
  { id: 'all', label: 'Show all steps' }, // i18n-ignore (translated at render)
  { id: 'hide', label: 'Hide steps' }, // i18n-ignore (translated at render)
];
export const chatStepsOf = (v: unknown): ChatSteps | null => (v === 'fold' || v === 'all' || v === 'hide' ? v : null);

/** The mode in effect: the person's choice, else by the Developer switch (off: Hide steps; on or unknown: Fold). */
export function chatStepsMode(saved: unknown, developer: boolean | undefined | null): ChatSteps {
  return chatStepsOf(saved) ?? (developer === false ? 'hide' : 'fold');
}

/** What the fold reads of a chat row: its kind (`tools` for a group of tool calls, `fold` for a server-folded turn),
 *  when it happened (for a group: the agent's first call, `end` its last; `by: "you"` when the group holds only
 *  commands the person ran from a card), for messages who sent them, for an activity row its act and text, for an
 *  agent text its text, for a status line its notice `tone` (`warn`/`danger` stay), `keep` when the server already
 *  decided, `running` for a running subagent that stays visible when its turn folds, and `files` for edited paths. */
export type FoldRow = {
  id: string;
  kind: string;
  at?: number;
  end?: number;
  by?: string;
  act?: string;
  text?: string;
  queued?: boolean;
  cardQ?: boolean;
  tone?: string;
  keep?: boolean;
  running?: boolean;
  files?: string[];
};

/** One row of what the chat shows: a row of the input (its index) or a fold holding some of them. */
export type FoldOut = { type: 'row'; i: number } | { type: 'fold'; id: string; rows: number[]; ms: number | null; stopped: boolean };

/**
 * Texts of this length (characters, trimmed) or longer are substantive. From real histories (30 tasks, 1,453 agent
 * texts the old rule folded): narration is short and ends at a cliff, 165 texts between 150 and 199 characters but
 * only 11 between 200 and 249; under 200 they announce the next step with a finding ("The rebase is clean. Pushing
 * and rebuilding iOS."), from 200 on they report to the person (what is merged, what waits, what they must do).
 */
export const SUBSTANTIVE_CHARS = 200;
const HEADING = /^[ \t]*#{1,6}[ \t]+\S/m;
const FENCE = /^[ \t]*(```|~~~)/m;
const TABLE_RULE = /^[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*\|/m;
const QUOTE = /^[ \t]*>[ \t]*\S/m;
const LIST_ITEM = /^[ \t]*(?:[-*+]|\d{1,3}[.)])[ \t]+\S/gm;
const PARAGRAPH_BREAK = /\n[ \t]*\n/;

/**
 * An agent text that stays visible in a finished turn although more work came after it: not short narration that
 * only announces the next step. Markdown structure (a heading, a code block, a table, a quote, two or more list
 * items), three or more paragraphs, or SUBSTANTIVE_CHARS characters. A single `[label](url)` link alone no longer
 * makes a short text substantive (it still counts together with other structure or length). No word lists: they would
 * know one language.
 */
export function substantive(text: string | undefined | null): boolean {
  const t = (text ?? '').trim();
  if (!t) return false;
  if (t.length >= SUBSTANTIVE_CHARS) return true;
  if (HEADING.test(t) || FENCE.test(t) || TABLE_RULE.test(t) || QUOTE.test(t)) return true;
  if ((t.match(LIST_ITEM)?.length ?? 0) >= 2) return true;
  return t.split(PARAGRAPH_BREAK).filter((p) => p.trim()).length >= 3;
}

/** A notice tone that stays visible (never folds, shown in Hide steps): `warn` or `danger` (one classifier, shared/items/noteitem.ts). */
export function toneWarns(tone: string | undefined | null): boolean {
  return tone === 'warn' || tone === 'danger';
}

const STEP_KINDS = new Set(['tool', 'command', 'tools', 'orchestrator']);
const CARD_KINDS = new Set(['ask', 'done', 'stack']);
/** A row that is a step: hidden by Hide steps, folded by Fold. */
export const isStep = (r: FoldRow) => STEP_KINDS.has(r.kind);
/** A grey line Hide steps leaves out too: the context compaction ("368k → 44k tokens") or a pre-folded turn. */
const quietOut = (r: FoldRow) => isStep(r) || r.kind === 'compact' || r.kind === 'fold';
const startsTurn = (r: FoldRow) => r.kind === 'user' && r.by !== 'orchestrator' && !r.queued && !r.cardQ;
/** "Sent now: the current step was stopped": a queued message went in at once; the turn goes on, nobody stopped it. */
const isSentNow = (r: FoldRow) => r.kind === 'activity' && r.act === 'stop' && (r.text ?? '').startsWith('Sent now');
/** The person (or another task's agent) stopped the turn. */
const isStop = (r: FoldRow) => r.kind === 'activity' && r.act === 'stop' && !isSentNow(r);
const folds = (r: FoldRow) => (isStep(r) && !r.running) || (r.kind === 'status' && !toneWarns(r.tone)) || isStop(r) || isSentNow(r);
const lastAt = (r: FoldRow) => r.end ?? r.at ?? 0;
/** A row of the agent's work, for the turn's time: not the person's own commands, not Taskdesk's status lines (a
 *  usage limit, a folder choice) or activity rows (a reminder, a rename, a reply hours later), not messages. A Stop
 *  counts: the turn ended there. */
const works = (r: FoldRow) => r.kind !== 'user' && r.kind !== 'status' && r.kind !== 'command' && !(r.kind === 'activity' && !isStop(r)) && !(r.kind === 'tools' && r.by === 'you');

/**
 * How long the agent worked in a turn (its rows `idx`, starting at `start`): from the message to the agent's last work.
 * Time it waited on the person does not count: a question on a card (asked while the agent waited at the card) starts
 * the clock again from the agent's last work before it; a turn whose message came while the last one still ran starts
 * when that one ended.
 */
function workTime(rows: FoldRow[], idx: number[], start: number): number | null {
  if (!(start > 0)) return null;
  let total = 0;
  let from = start;
  let to = start;
  for (const i of idx.slice(1)) {
    const r = rows[i];
    // A question on a card: the agent had stopped at the card and works again from here.
    if (r.kind === 'user' && r.cardQ && (r.at ?? 0) > to) {
      total += to - from;
      from = to = r.at!;
    }
    if (!works(r)) continue;
    const t = lastAt(r);
    if (t > to) to = t;
  }
  total += to - from;
  return total >= 0 ? total : null;
}

/**
 * The chat's rows in `mode`. `live`: the agent works now; `liveSince`: when its turn started (task.turnStartedAt):
 * every turn with a row from then on still runs (also one a message the agent read mid-turn split). Without it, the
 * last turn is the one that runs.
 */
export function foldTurns(rows: FoldRow[], o: { mode: ChatSteps; live?: boolean; liveSince?: number | null }): FoldOut[] {
  const all = rows.map((_, i): FoldOut => ({ type: 'row', i }));
  if (o.mode === 'all') return all;
  // Turns: [start, end) index ranges; the rows before the first message are a turn too.
  const turns: [number, number][] = [];
  let from = 0;
  rows.forEach((r, i) => {
    if (startsTurn(r)) {
      if (i > from) turns.push([from, i]);
      from = i;
    }
  });
  if (from < rows.length) turns.push([from, rows.length]);
  const out: FoldOut[] = [];
  const one = (i: number) => out.push({ type: 'row', i });
  let lastEnd = 0;
  turns.forEach(([a, b], t) => {
    const idx = Array.from({ length: b - a }, (_, k) => a + k);
    const running = o.live && (t === turns.length - 1 || (o.liveSince != null && idx.some((i) => lastAt(rows[i]) >= o.liveSince!)));
    // Hide steps while the turn runs: the agent's texts as they come, no step lines (the Working line shows the work).
    if (running) return idx.forEach((i) => (o.mode === 'hide' && quietOut(rows[i]) ? null : one(i)));
    // The texts that stay: the final answer (the last agent text with no Stop after it), the last agent text
    // immediately before each card (with no step between it and the card) and every substantive text (an answer the
    // agent wrote on the way). Hide steps keeps the last text before a Stop: it shows no fold line where the text
    // could open again.
    const kept = new Set<number>();
    let last = -1;
    let lastForCard = -1;
    for (const i of idx) {
      if (rows[i].kind === 'assistant' && substantive(rows[i].text)) kept.add(i);
      if (rows[i].kind === 'assistant') {
        last = i;
        lastForCard = i;
      } else if (isStep(rows[i])) {
        lastForCard = -1;
      } else if (CARD_KINDS.has(rows[i].kind)) {
        if (lastForCard >= 0) kept.add(lastForCard);
        last = -1;
        lastForCard = -1;
      } else if (isStop(rows[i]) && o.mode !== 'hide') {
        last = -1;
        lastForCard = -1;
      }
    }
    if (last >= 0) kept.add(last);
    const startAt = Math.max(rows[a].at ?? 0, rows[a].kind === 'user' ? lastEnd : 0);
    for (const i of idx) if (works(rows[i])) lastEnd = Math.max(lastEnd, lastAt(rows[i]));
    const held = idx.filter((i) => {
      const r = rows[i];
      if (r.running) return false;
      if (o.mode === 'fold' && r.keep !== undefined) return !r.keep;
      if (o.mode === 'hide' && r.keep !== undefined && r.kind !== 'assistant' && !isStop(r)) return !r.keep;
      if (o.mode === 'hide' && r.kind === 'assistant' && r.keep === true) return false;
      return folds(r) || (r.kind === 'assistant' && !kept.has(i));
    });
    // Hide steps, a finished turn: the person's messages, the final answer, substantive texts, the cards (and errors, activity rows such
    // as "You stopped the agent"); no steps, no texts on the way, no fold line.
    if (o.mode === 'hide') {
      const hidden = new Set(held);
      return idx.forEach((i) => ((hidden.has(i) && !isStop(rows[i])) || rows[i].kind === 'compact' || rows[i].kind === 'fold' ? null : one(i)));
    }
    // Nothing of the agent's to fold (no step of its own, no Stop; a command the person ran is theirs): as it is.
    if (!held.some((i) => (isStep(rows[i]) && works(rows[i])) || isStop(rows[i]))) return idx.forEach(one);
    const ms = workTime(rows, idx, startAt);
    const stopped = held.some((i) => isStop(rows[i]));
    const heldSet = new Set(held);
    for (const i of idx) {
      if (i === held[0]) out.push({ type: 'fold', id: `fold-${rows[i].id}`, rows: held, ms, stopped });
      else if (!heldSet.has(i)) one(i);
    }
  });
  return out;
}

/** Deduplicated edited file paths for each finished turn that edited at least one file, keyed by the index of that
 *  turn's last row in `rows` (or its last visible row in `out` when `out` is passed). */
export function turnEditedFiles(rows: FoldRow[], o: { live?: boolean; liveSince?: number | null } = {}): Map<number, string[]> {
  const turns: [number, number][] = [];
  let from = 0;
  rows.forEach((r, i) => {
    if (startsTurn(r)) {
      if (i > from) turns.push([from, i]);
      from = i;
    }
  });
  if (from < rows.length) turns.push([from, rows.length]);
  const result = new Map<number, string[]>();
  turns.forEach(([a, b], t) => {
    const idx = Array.from({ length: b - a }, (_, k) => a + k);
    const running = o.live && (t === turns.length - 1 || (o.liveSince != null && idx.some((i) => lastAt(rows[i]) >= o.liveSince!)));
    if (running) return;
    const seen = new Set<string>();
    for (const i of idx) for (const f of rows[i].files ?? []) if (f) seen.add(f);
    if (seen.size) result.set(b - 1, [...seen]);
  });
  return result;
}

/** The "N files changed" line at the end of a turn that edited files. */
export function filesChangedLabel(count: number, tr: Tr): string {
  return tr(count === 1 ? '{n} file changed' : '{n} files changed', { n: count });
}

/** A turn's time as "45s", "2m 3s", "1h 4m" (the same words in every language). */
export function turnTime(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${m}m ${s % 60}s` : `${m}m`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
}

type Tr = (key: string, vars?: Record<string, string | number>) => string;

/** The fold's line: "Worked for 2m 3s", "Stopped after 1m", or "Worked" without times (very old rows). */
export function foldLabel(f: { ms: number | null; stopped: boolean }, tr: Tr): string {
  if (f.ms == null) return tr(f.stopped ? 'Stopped' : 'Worked');
  return tr(f.stopped ? 'Stopped after {time}' : 'Worked for {time}', { time: turnTime(f.ms) });
}
export const FOLD_KEYS = ['Worked', 'Stopped', 'Worked for {time}', 'Stopped after {time}', 'Steps in the chat', '{n} file changed', '{n} files changed', ...CHAT_STEPS.map((c) => c.label)];
