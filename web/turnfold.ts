// How much of the agent's work the chat shows (the person's setting "Steps in the chat"): a finished turn folds into
// one line "Worked for 2m 3s" (or "Stopped after 1m"), all steps show, or only messages and cards. Pure; the phone
// apps port it (TurnFold.swift, TurnFold.kt) and all three run web/turnfold.cases.json.
//
// A turn starts at a message of the person (or Taskdesk, a coordinator, another task): every row up to the next one
// belongs to it. A queued message (sent while the agent works, not read yet) and a question on a card start none.
// What folds: tool calls and commands, orchestrator notes, status lines, the "Stopped" row and every agent text but the
// final answer. The final answer is the turn's last agent text, unless a card comes after it (then the card is the
// answer and the text folds too) or the person stopped the agent after it. Cards, errors, compaction rows, the
// person's messages and every other row stay where they are; the fold line takes the place of the first row it holds.
// A turn that still runs never folds.
// Hide steps, the quietest: a finished turn shows only the person's messages, its final answer and cards (errors and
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

/** What the fold reads of a chat row: its kind (`tools` for a group of tool calls), when it happened (for a group:
 *  its first call, `end` its last), and for messages who sent them. */
export type FoldRow = { id: string; kind: string; at?: number; end?: number; by?: string; act?: string; queued?: boolean; cardQ?: boolean };

/** One row of what the chat shows: a row of the input (its index) or a fold holding some of them. */
export type FoldOut = { type: 'row'; i: number } | { type: 'fold'; id: string; rows: number[]; ms: number | null; stopped: boolean };

const STEP_KINDS = new Set(['tool', 'command', 'tools', 'orchestrator']);
const CARD_KINDS = new Set(['ask', 'done', 'stack']);
/** A row that is a step: hidden by Hide steps, folded by Fold. */
export const isStep = (r: FoldRow) => STEP_KINDS.has(r.kind);
const startsTurn = (r: FoldRow) => r.kind === 'user' && r.by !== 'orchestrator' && !r.queued && !r.cardQ;
const isStop = (r: FoldRow) => r.kind === 'activity' && r.act === 'stop';
const folds = (r: FoldRow) => isStep(r) || r.kind === 'status' || isStop(r);
const lastAt = (r: FoldRow) => r.end ?? r.at ?? 0;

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
  turns.forEach(([a, b], t) => {
    const idx = Array.from({ length: b - a }, (_, k) => a + k);
    const running = o.live && (t === turns.length - 1 || (o.liveSince != null && idx.some((i) => lastAt(rows[i]) >= o.liveSince!)));
    // Hide steps while the turn runs: the agent's texts as they come, no step lines (the Working line shows the work).
    if (running) return idx.forEach((i) => (o.mode === 'hide' && isStep(rows[i]) ? null : one(i)));
    // The final answer: the last agent text with no card (it is the answer then) and no Stop after it.
    let final = -1;
    for (const i of idx) {
      if (rows[i].kind === 'assistant') final = i;
      else if (CARD_KINDS.has(rows[i].kind) || isStop(rows[i])) final = -1;
    }
    const held = idx.filter((i) => folds(rows[i]) || (rows[i].kind === 'assistant' && i !== final));
    // Hide steps, a finished turn: the person's messages, the final answer, the cards (and errors, activity rows such
    // as "You stopped the agent"); no steps, no texts on the way, no fold line.
    if (o.mode === 'hide') return idx.forEach((i) => (held.includes(i) && !isStop(rows[i]) ? null : one(i)));
    if (!held.some((i) => isStep(rows[i]) || isStop(rows[i]))) return idx.forEach(one);
    const start = rows[a].at ?? 0;
    const end = Math.max(...idx.map((i) => lastAt(rows[i])));
    const ms = start > 0 && end >= start ? end - start : null;
    const stopped = held.some((i) => isStop(rows[i]));
    for (const i of idx) {
      if (i === held[0]) out.push({ type: 'fold', id: `fold-${rows[i].id}`, rows: held, ms, stopped });
      else if (!held.includes(i)) one(i);
    }
  });
  return out;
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
export const FOLD_KEYS = ['Worked', 'Stopped', 'Worked for {time}', 'Stopped after {time}', 'Steps in the chat', ...CHAT_STEPS.map((c) => c.label)];
