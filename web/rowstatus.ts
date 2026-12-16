// A task row's status line in the lists (web sidebar, iPhone, Android): the title, and under it one short status in
// its colour. Which colour (`kind`) and which word (`word`) is this one rule; each client turns the word into its own
// text ("Back 3 pm", "Next run 9:00", the Now line). Every case of rowstatus.cases.json runs here, in the iPhone's
// RowStatusTests and Android's RowStatusTest: change them together.

/** The colour: green while working, blue for the person's turn, red for an error, orange for a limit, grey else. */
export type RowKind = 'work' | 'need' | 'bad' | 'limit' | 'done' | 'later' | 'flow' | 'idle';

/** The status word: `now` is the working task's Now line (or "Working" without one), `back`/`nextRun` carry a time. */
export type RowWord =
  | 'room' | 'now' | 'passkey' | 'back' | 'later' | 'nextRun' | 'workflow'
  | 'loginExpired' | 'noModel' | 'limit' | 'turnFailed' | 'error' | 'done' | 'yourTurn' | '';

/** What the rule reads of a task, plus its list (web/view.ts `viewOf`) and `needsYou`. */
export type RowTask = {
  busy: boolean;
  status: string;
  pending?: string | null;
  approval?: string | null;
  placeWait?: unknown;
  limitLogin?: boolean | null;
  /** No model was ever connected (a fresh install before the tour's model step): "No model", never "Login expired". */
  limitNoModel?: boolean | null;
  /** The wait follows a failed turn: the "!" mark and "Turn failed", not a limit. */
  limitFailed?: string | null;
  /** The task's provider was removed: the gauge stays, the word is "No model". */
  limitRemoved?: string | null;
  remindAt?: number | null;
};

export function rowKind(t: RowTask, view: string, needsYou: boolean): RowKind {
  // At work also between the agent's own turns (status working: a new task before its first turn, the orchestrator
  // deciding after a stop) and while its turn waits for room: never a "Done" check before the task really stopped.
  if (t.busy || t.placeWait || (t.status === 'working' && !needsYou)) return 'work';
  if (view === 'reminders') return 'later';
  if (view === 'workflows' && !needsYou) return 'flow';
  if (t.status === 'input' && t.pending === 'error') return 'bad';
  if (t.status === 'input' && t.pending === 'limit') return t.limitFailed ? 'bad' : 'limit';
  if (t.status === 'input' && t.pending === 'done') return 'done';
  if (needsYou) return 'need';
  // A reply to read sits in Needs input until the person sends it back: their turn too.
  if (view === 'input' && t.pending === 'reply') return 'need';
  return 'idle';
}

/** What a limit wait really is: no model (never connected, or the task's provider was removed), an expired login, else a limit. */
function limitWord(t: RowTask): 'noModel' | 'loginExpired' | 'limit' {
  return t.limitNoModel || t.limitRemoved ? 'noModel' : t.limitLogin ? 'loginExpired' : 'limit';
}

/** The word under the title; `hasRun`: the workflow knows its next run. */
export function rowWord(t: RowTask, view: string, needsYou: boolean, hasRun = false): RowWord {
  if (t.placeWait) return 'room';
  const kind = rowKind(t, view, needsYou);
  if (kind === 'work') return 'now';
  if (t.approval) return 'passkey';
  if (kind === 'later') return t.remindAt ? 'back' : 'later';
  if (kind === 'flow') return hasRun ? 'nextRun' : 'workflow';
  if (kind === 'limit') return limitWord(t);
  if (kind === 'bad' && t.limitFailed) return 'turnFailed';
  return ({ bad: 'error', done: 'done', need: 'yourTurn', idle: 'done' } as const)[kind];
}

/** The round mark at the start of a row, so the state reads at a glance: a spinner while it works, "?" when it is the
 * person's turn, a key for a passkey, "!" for an error, a gauge for a limit, a check when done, a clock in Later, the
 * repeat arrows for a workflow between runs, the box when archived, an empty ring else. */
export type RowMark =
  | 'working' | 'question' | 'passkey' | 'error' | 'limit' | 'done' | 'later' | 'workflow' | 'archived' | 'idle';

/** A mark's spoken label (English; translated where it is shown, StatusMark's `label`). */
export const ROW_MARK_TEXT: Record<RowMark, string> = { // i18n-ignore
  // i18n-ignore
  working: 'Working', question: 'Needs you', passkey: 'Waits for your passkey', error: 'Error', limit: 'Limit',
  done: 'Done', later: 'Later', workflow: 'Scheduled', archived: 'Archived', idle: 'Idle',
};

export function rowMark(t: RowTask, view: string, needsYou: boolean): RowMark {
  const kind = rowKind(t, view, needsYou);
  if (kind === 'work') return 'working';
  if (t.approval) return 'passkey';
  if (kind === 'idle') return view === 'archived' || t.status === 'archived' ? 'archived' : 'done';
  return ({ need: 'question', bad: 'error', limit: 'limit', done: 'done', later: 'later', flow: 'workflow' } as const)[kind];
}

/** The spoken label of a limit mark when the wait is no usage limit (#1361): no model connected or a removed provider,
 * or a login that expired; null keeps the mark's own label ("Limit"). The gauge itself stays, the same in the phone apps. */
export function rowMarkLabel(t: RowTask, mark: RowMark): string | null {
  if (mark !== 'limit') return null;
  const w = limitWord(t);
  return w === 'limit' ? null : ROW_WORD_TEXT[w];
}

/** What a row's mark says to a screen reader and on hover (English, translate it where it is shown). */
export function rowMarkText(t: RowTask, mark: RowMark): string {
  return rowMarkLabel(t, mark) ?? ROW_MARK_TEXT[mark];
}

/** The plain English text of a word without a time ("Your turn", "Error", …); `now`, `back`, `nextRun` need theirs. */
export const ROW_WORD_TEXT: Record<RowWord, string> = {
  room: 'Waiting for room', now: 'Working', passkey: 'Passkey', back: 'Later', later: 'Later', nextRun: 'Scheduled',
  workflow: 'Scheduled', loginExpired: 'Login expired', noModel: 'No model', limit: 'Limit', turnFailed: 'Turn failed', error: 'Error', done: 'Done', yourTurn: 'Your turn', '': '',
};
