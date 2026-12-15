// The chat's typed item (shared/contracts/chatitem.schema.json) of one stored event: `toItem(event)`. Pure, never
// throws, for every event kind Taskdesk ever stored (also old shapes, and the phone's slim events of server/mobile.ts).
// The server sends it as the event's `item`, next to the event's older fields (dual-write on the wire); stored events
// never change on disk. Old events get it on read from what they hold (labels from toolItem/noteItem/stepNote/
// activityItem, the same rules as the older fields); new events also carry what the engines say where they are made
// (a tool's `status`, a command's `exitCode`, an agent text's `phase`, a message's `origin`). A kind it does not know
// (an old `mail` row) gives null: no item, the apps skip it as before.
import type { Action, ChatItem, ItemStatus, Origin, OriginKind, Part, Phase, RequestStatus, Tone } from '../contracts/chatitem.gen.ts';
import { ACTION_KEY_VALUES, ITEM_STATUS_VALUES, ORIGIN_KIND_VALUES, PHASE_VALUES, TONE_VALUES } from '../contracts/chatitem.gen.ts';
import { parseInput, splitMcp, toolArgs, toolItem, type ToolItem } from './toolitem.ts';
import { noteDef, noteItem, type NotePart } from './noteitem.ts';
import { stepNote } from './stepnote.ts';
import { actIcon, activityItem } from './activityitem.ts';

/** What toItem reads: any stored (or served) event. Every field is checked before use. */
export type ItemEvent = { id?: unknown; at?: unknown; kind?: unknown } & Record<string, unknown>;
export type ToItemOptions = {
  /** When the task's running turn started (ms); a step of an earlier turn that never got its result was interrupted.
   *  Infinity: no turn runs. Undefined: not known (such a step reads as running, as the older fields say). The
   *  server leaves it out: a served item says `running` until the step has its result, and the app shows a step of a
   *  turn that is over as stopped, as it does with the older fields. */
  liveSince?: number;
  /** At most this much of an output or an edit's text (default ITEM_OUTPUT_MAX); the phones get less. */
  outputMax?: number;
};

/** How much of a step's output, a command's output and an edit's old and new text an item carries (the full output
 *  stays in the event's older fields for now; a later PR loads it on demand). */
export const ITEM_OUTPUT_MAX = 4000;
export const ITEM_DIFF_MAX = 4000;
/** How much of a card's question or summary the item carries as its title. */
export const ITEM_TITLE_MAX = 300;

const str = (x: unknown): string | undefined => (typeof x === 'string' ? x : undefined);
const num = (x: unknown): number | undefined => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const strMap = (x: unknown): Record<string, string> | undefined => {
  if (!isObj(x)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(x)) if (typeof v === 'string') out[k] = v;
  return Object.keys(out).length ? out : undefined;
};
/** A part (key, vars, nested subs) as the contract has it; depth-limited (a stored part is never deep). */
function part(x: unknown, depth = 0): Part | undefined {
  if (!isObj(x) || typeof x.key !== 'string' || depth > 4) return undefined;
  const vars = strMap(x.vars);
  const subs = partMap(x.subs, depth + 1);
  return { key: x.key, ...(vars ? { vars } : {}), ...(subs ? { subs } : {}) };
}
function partMap(x: unknown, depth = 0): Record<string, Part> | undefined {
  if (!isObj(x)) return undefined;
  const out: Record<string, Part> = {};
  for (const [k, v] of Object.entries(x)) {
    const p = part(v, depth);
    if (p) out[k] = p;
  }
  return Object.keys(out).length ? out : undefined;
}
/** Cut a text to `max` UTF-16 units without splitting a surrogate pair. */
function cutText(s: string, max: number): { text: string; cut: boolean } {
  if (s.length <= max) return { text: s, cut: false };
  let end = max;
  const c = s.charCodeAt(end - 1);
  if (c >= 0xd800 && c <= 0xdbff) end--;
  return { text: s.slice(0, end), cut: true };
}
const output = (x: unknown, max = ITEM_OUTPUT_MAX): { output?: string; outputCut?: true } => {
  const s = str(x);
  if (s === undefined || s === '') return {};
  const c = cutText(s, max);
  return { output: c.text, ...(c.cut ? { outputCut: true } : {}) };
};
const clean = <T extends Record<string, unknown>>(o: T): T => {
  for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k];
  return o;
};
const valid = <T extends string>(values: readonly T[], x: unknown): T | undefined => (typeof x === 'string' && (values as readonly string[]).includes(x) ? (x as T) : undefined);

/** The exit code a shell command wrote in its result (Claude Code: "Exit code 2\n…", built-in loop: "…\n[exit code 2]");
 *  null when the text does not say one. */
export function exitCodeOf(text: unknown): number | null {
  if (typeof text !== 'string') return null;
  const head = /^Exit code (-?\d{1,4})\b/.exec(text.trimStart());
  if (head) return Number(head[1]);
  const tail = /\[exit code (-?\d{1,4})\]\s*$/.exec(text);
  return tail ? Number(tail[1]) : null;
}

/** An engine's status word of a tool call (Codex item.status, ACP tool_call status) as the item's status; undefined for
 *  a word it does not know. */
export function engineStatus(s: unknown): ItemStatus | undefined {
  switch (s) {
    case 'pending':
      return 'pending';
    case 'in_progress':
    case 'running':
      return 'running';
    case 'completed':
    case 'success':
      return 'completed';
    case 'failed':
    case 'error':
      return 'failed';
    case 'declined':
    case 'cancelled':
    case 'canceled':
      return 'cancelled';
    default:
      return undefined;
  }
}

/** Running, unless its turn is over: then it was interrupted. */
const live = (at: number, o: ToItemOptions): ItemStatus => (o.liveSince !== undefined && at < o.liveSince ? 'interrupted' : 'running');

/** The base fields of every item. */
function base<T extends ChatItem['type']>(ev: ItemEvent, type: T, status: ItemStatus): { id: string; type: T; at: number; status: ItemStatus } {
  return { id: str(ev.id) ?? '', type, at: num(ev.at) ?? 0, status };
}

/** The label fields of a tool's item. */
function toolLabel(t: ToolItem) {
  return clean({
    labelKey: t.labelKey,
    vars: t.labelVars && Object.keys(t.labelVars).length ? t.labelVars : undefined,
    subs: t.labelSub ? { sub: part(t.labelSub)! } : undefined,
    label: t.label,
    icon: t.icon,
    act: t.act,
    source: t.source ? { name: t.source.name } : undefined,
  });
}

/** A tool event's item, by its act. */
function toolEventItem(ev: ItemEvent, o: ToItemOptions): ChatItem {
  const name = str(ev.name) ?? '';
  const stored = typeof ev.labelKey === 'string' && typeof ev.act === 'string';
  const t: ToolItem = stored
    ? { act: ev.act as ToolItem['act'], label: str(ev.label) ?? '', labelKey: ev.labelKey as string, labelVars: strMap(ev.labelVars), labelSub: part(ev.labelSub), icon: (str(ev.icon) ?? 'wrench') as ToolItem['icon'], ...(isObj(ev.source) && typeof ev.source.name === 'string' ? { source: { name: ev.source.name } } : {}), ...(ev.quiet === true ? { quiet: true as const } : {}) }
    : toolItem({ name, input: ev.input, summary: str(ev.summary), file: str(ev.file) });
  const at = num(ev.at) ?? 0;
  const sub = isObj(ev.sub) ? ev.sub : undefined;
  // A tool call's result: none yet means it runs (the phone's slim event says `running`). A Codex file change has no
  // result, only whether it failed.
  const waiting = 'running' in ev && !('input' in ev) ? ev.running === true : ev.result === undefined && ev.isError === undefined;
  const code = num(ev.exitCode) ?? (t.act === 'command' && ev.isError === true ? exitCodeOf(ev.result) : null);
  let status: ItemStatus =
    valid(ITEM_STATUS_VALUES, ev.status) ??
    (sub?.status === 'running' ? live(at, o) : sub?.status === 'failed' ? 'failed' : sub?.status === 'stopped' ? 'interrupted' : undefined) ??
    (ev.isError === true || (code !== null && code !== 0) ? 'failed' : waiting ? live(at, o) : 'completed');
  if (status === 'running' && o.liveSince !== undefined && at < o.liveSince) status = 'interrupted';
  const label = toolLabel(t);
  const parsed = parseInput(ev.input);
  const input: Record<string, unknown> = Array.isArray(parsed) ? {} : parsed;
  const pick = (...keys: string[]) => keys.map((k) => str(input[k])).find((v) => v !== undefined && v !== '');
  const timing = clean({ startedAt: num(sub?.startedAt) ?? at, endedAt: num(sub?.endedAt) ?? num(ev.endedAt) });
  const common = { id: str(ev.id) ?? '', at, status, ...label, ...timing };
  const max = o.outputMax ?? ITEM_OUTPUT_MAX;
  const diffMax = Math.min(max, ITEM_DIFF_MAX);
  switch (t.act) {
    case 'think': {
      const ms = num(input.ms);
      const text = str(ev.result);
      return clean({ ...common, type: 'reasoning' as const, text: text === undefined ? undefined : cutText(text, max).text, durationMs: ms });
    }
    case 'command': {
      const command = toolArgs({ name, input: ev.input }).command ?? str(ev.cmd) ?? pick('command', 'cmd') ?? t.label;
      return clean({ ...common, type: 'command' as const, command, ranBy: 'agent' as const, exitCode: code ?? undefined, ...output(ev.result, max) });
    }
    case 'edit': {
      const changes = Array.isArray(parsed) ? parsed.filter(isObj) : [];
      const path = str(ev.file) ?? pick('file_path', 'path', 'notebook_path', 'target_file', 'TargetFile') ?? str(changes[0]?.path) ?? '';
      const kind = str(changes[0]?.kind);
      const change: 'create' | 'delete' | 'edit' = t.labelKey.startsWith('Created') || kind === 'add' ? 'create' : kind === 'delete' ? 'delete' : 'edit';
      const oldText = pick('old_string', 'oldText', 'old_str');
      const newText = pick('new_string', 'newText', 'new_str', 'content', 'Content');
      return clean({
        ...common,
        type: 'file_change' as const,
        path,
        change,
        added: num(ev.added),
        removed: num(ev.removed),
        oldText: oldText === undefined ? undefined : cutText(oldText, diffMax).text,
        newText: newText === undefined ? undefined : cutText(newText, diffMax).text,
      });
    }
    case 'search':
      return clean({ ...common, type: 'search' as const, tool: name, query: pick('pattern', 'query', 'glob', 'q'), path: pick('path') });
    case 'web':
      return clean({ ...common, type: 'web' as const, tool: name, url: pick('url'), query: pick('query', 'q') });
    case 'browser':
      return clean({ ...common, type: 'browser' as const, tool: name, url: pick('url') });
    case 'computer':
      return clean({ ...common, type: 'computer' as const, tool: name, app: pick('app', 'app_name', 'appName', 'application') });
    case 'agent':
      return clean({
        ...common,
        type: 'subagent' as const,
        description: pick('description', 'prompt'),
        toolUses: num(sub?.toolUses),
        tokens: num(sub?.tokens),
        result: str(sub?.summary) ?? (str(ev.result) === undefined ? undefined : cutText(str(ev.result)!, max).text),
      });
    case 'plan':
      return clean({ ...common, type: 'todo_list' as const, tool: name, quiet: t.quiet === true || undefined });
    default: {
      const mcp = splitMcp(name);
      const read = t.act === 'read' ? pick('file_path', 'path', 'notebook_path', 'target_file', 'absolute_path') ?? str(ev.file) : undefined;
      return clean({ ...common, type: 'dynamic_tool' as const, tool: mcp?.tool ?? name, server: mcp?.server, path: read, ...output(ev.result, max) });
    }
  }
}

/** The label fields of a note (status line, error, Taskdesk's message): by key when stored (direct tone/icon lookup,
 *  no English regex), else English-match backfill (`noteItem`) for old stored events. */
function noteLabel(ev: ItemEvent) {
  const text = str(ev.text) ?? '';
  const isErr = ev.kind === 'error';
  if (typeof ev.labelKey === 'string') {
    const def = noteDef(ev.labelKey);
    const vars = strMap(ev.vars) ?? strMap(ev.labelVars);
    const subs = partMap(ev.subs) ?? partMap(ev.labelSubs);
    const tone: Tone = valid(TONE_VALUES, ev.tone) ?? (isErr ? 'danger' : def?.tone ?? 'info');
    const rawIcon = str(ev.icon) ?? def?.icon ?? (isErr ? 'danger' : 'info');
    const icon = isErr && rawIcon === 'warn' ? 'danger' : rawIcon;
    return { tone, label: clean({ labelKey: ev.labelKey, vars: vars && Object.keys(vars).length ? vars : undefined, subs, label: text || undefined, icon }) };
  }
  const n = noteItem({ kind: String(ev.kind), text, by: str(ev.by) });
  const tone: Tone = valid(TONE_VALUES, ev.tone) ?? (isErr ? 'danger' : n.tone);
  const icon = str(ev.icon) ?? n.icon;
  return { tone, label: clean({ labelKey: n.labelKey, vars: n.labelVars && Object.keys(n.labelVars).length ? n.labelVars : undefined, subs: partMap(n.labelSubs as Record<string, NotePart> | undefined), label: text || undefined, icon }) };
}

/** A notice's optional button action, validated against the contract. */
function actionOf(x: unknown): Action | undefined {
  if (!isObj(x)) return undefined;
  const key = valid(ACTION_KEY_VALUES, x.key);
  if (!key) return undefined;
  const arg = str(x.arg);
  return arg !== undefined ? { key, arg } : { key };
}

const AGENT_NOTE_PREFIX = /^\[A note from the agent of the task "([^"]+)"/;
const AUTOMATION_PREFIX = /^(?:Scheduled run\b|\[Scheduled\b|Gate\b|Setup with |Inbox\b|Care repair\b|New items in your Inbox\b)/;

/** Who made a user message: as stored, else from `by` and known legacy prompt prefixes. */
export function originOf(ev: ItemEvent): Origin {
  const o = ev.origin;
  if (isObj(o)) {
    const kind = valid(ORIGIN_KIND_VALUES, o.kind);
    if (kind) return clean({ kind, person: str(o.person), jobId: str(o.jobId), taskId: str(o.taskId) });
  }
  const by = str(ev.by);
  if (by === 'person' || by === 'tim' || by === undefined) {
    const person = str(ev.person);
    return person ? { kind: 'person', person } : { kind: 'person' };
  }
  if (by === 'orchestrator') return { kind: 'orchestrator' };
  if (by === 'coordinator') return { kind: 'agent' };
  const text = str(ev.text) ?? '';
  if (AGENT_NOTE_PREFIX.test(text)) return { kind: 'agent' };
  if (AUTOMATION_PREFIX.test(text)) return { kind: 'automation' };
  return { kind: 'taskdesk' };
}

function actionOf(x: unknown): Action | undefined {
  if (!isObj(x)) return undefined;
  const key = valid(ACTION_KEY_VALUES, x.key);
  if (!key) return undefined;
  return clean({ key, arg: str(x.arg) });
}

/** The item of one event, or null for a kind no app shows (an old `mail` row, anything unknown). Never throws. */
export function toItem(ev: ItemEvent, o: ToItemOptions = {}): ChatItem | null {
  try {
    return itemOf(ev, o);
  } catch {
    return null;
  }
}

function itemOf(ev: ItemEvent, o: ToItemOptions): ChatItem | null {
  if (!isObj(ev)) return null;
  const at = num(ev.at) ?? 0;
  switch (ev.kind) {
    case 'user': {
      const origin = originOf(ev);
      const note = origin.kind === 'taskdesk' ? noteLabel(ev).label : {};
      return clean({ ...base(ev, 'user_message', ev.queued === true ? 'pending' : 'completed'), ...note, label: undefined, text: str(ev.text) ?? '', origin, queued: ev.queued === true || undefined });
    }
    case 'assistant':
      return clean({ ...base(ev, 'assistant_message', 'completed'), text: str(ev.text) ?? '', phase: valid<Phase>(PHASE_VALUES, ev.phase) });
    // An Answer card of the removed `answer` tool (events before 01.12.2026; normalizeEvent turns it into this text).
    case 'answer':
      return clean({ ...base(ev, 'assistant_message', 'completed'), text: `**${str(ev.question) ?? ''}**\n\n${str(ev.answer) ?? ''}` });
    case 'tool':
      return toolEventItem(ev, o);
    case 'command': {
      const step = typeof ev.labelKey === 'string' ? { labelKey: ev.labelKey, labelVars: strMap(ev.labelVars), icon: str(ev.icon) } : stepNote(ev as Parameters<typeof stepNote>[0]);
      const code = ev.exitCode === null ? null : (num(ev.exitCode) ?? null);
      const status: ItemStatus = valid(ITEM_STATUS_VALUES, ev.status) ?? (code === null ? live(at, o) : code === 0 ? 'completed' : 'failed');
      const secret = ev.secret === true;
      return clean({
        ...base(ev, 'command', status),
        labelKey: step?.labelKey,
        vars: step?.labelVars,
        icon: step?.icon,
        act: 'command',
        command: str(ev.command) ?? '',
        ranBy: ev.where === 'mac' ? ('mac' as const) : ('person' as const),
        exitCode: code,
        ...(secret ? {} : output(ev.output, o.outputMax)),
        secret: secret || undefined,
        person: str(ev.approvedBy),
      });
    }
    case 'orchestrator': {
      const step = typeof ev.labelKey === 'string' ? { labelKey: ev.labelKey, icon: str(ev.icon) } : stepNote(ev as Parameters<typeof stepNote>[0]);
      return clean({ ...base(ev, 'notice', 'completed'), labelKey: step?.labelKey, icon: step?.icon ?? 'orchestrator', act: 'orchestrator', tone: 'info' as Tone, text: str(ev.text) ?? '', detail: str(ev.reason) });
    }
    case 'status': {
      const n = noteLabel(ev);
      return clean({ ...base(ev, 'notice', 'completed'), ...n.label, tone: n.tone, text: str(ev.text) ?? '', action: actionOf(ev.action) });
    }
    case 'error': {
      const n = noteLabel(ev);
      return clean({ ...base(ev, 'error', 'completed'), ...n.label, text: str(ev.text) ?? '', failure: str(ev.failure), retry: typeof ev.retry === 'boolean' ? ev.retry : undefined });
    }
    case 'compact': {
      const step = typeof ev.labelKey === 'string' ? { labelKey: ev.labelKey, icon: str(ev.icon), sizeKey: str(ev.sizeKey), sizeVars: strMap(ev.sizeVars) } : stepNote(ev as Parameters<typeof stepNote>[0]);
      const before = num(ev.before);
      return clean({
        ...base(ev, 'compaction', 'completed'),
        labelKey: step?.labelKey,
        icon: step?.icon,
        trigger: ev.trigger === 'manual' ? ('manual' as const) : ('auto' as const),
        before: before === undefined ? 0 : Math.max(0, Math.round(before)),
        after: num(ev.after) === undefined ? undefined : Math.max(0, Math.round(num(ev.after)!)),
        summary: str(ev.summary),
        sizeKey: step?.sizeKey,
        sizeVars: step?.sizeVars && Object.keys(step.sizeVars).length ? step.sizeVars : undefined,
      });
    }
    case 'activity': {
      const has = typeof ev.icon === 'string' || typeof ev.labelKey === 'string';
      const a = has
        ? { icon: str(ev.icon) ?? actIcon(str(ev.act)), labelKey: str(ev.labelKey), labelVars: strMap(ev.vars) ?? strMap(ev.labelVars), labelSubs: ev.subs ?? ev.labelSubs, whoKey: str(ev.whoKey), whoVars: strMap(ev.whoVars) }
        : activityItem({ act: str(ev.act), text: str(ev.text), who: str(ev.who) });
      const ref = isObj(ev.ref) && typeof ev.ref.id === 'string' && typeof ev.ref.title === 'string' ? { id: ev.ref.id, title: ev.ref.title } : undefined;
      return clean({
        ...base(ev, 'activity', 'completed'),
        labelKey: a.labelKey,
        vars: a.labelVars && Object.keys(a.labelVars).length ? a.labelVars : undefined,
        subs: partMap(a.labelSubs),
        icon: a.icon,
        act: str(ev.act),
        text: str(ev.text) ?? '',
        ref,
        who: str(ev.who),
        whoKey: a.whoKey,
        whoVars: a.whoVars,
        url: str(ev.url),
        title: str(ev.title),
        where: str(ev.where),
      });
    }
    case 'slash':
      return clean({ ...base(ev, 'command', 'completed'), icon: 'terminal', act: 'command', command: `/${str(ev.name) ?? ''}`, ranBy: 'taskdesk' as const, ...output(ev.text, o.outputMax) });
    case 'ask': {
      const rs: RequestStatus = str(ev.closed) ? 'closed' : ev.answered === true ? 'answered' : 'pending';
      return request(ev, 'ask', rs, str(ev.question), str(ev.closed));
    }
    case 'done': {
      const chosen = num(ev.chosen) !== undefined || (Array.isArray(ev.chosenMany) && ev.chosenMany.length > 0) || !!str(ev.newTaskId) || (Array.isArray(ev.newTaskIds) && ev.newTaskIds.length > 0);
      return request(ev, 'done', chosen ? 'answered' : 'pending', str(ev.summary));
    }
    case 'stack': {
      const cards = Array.isArray(ev.cards) ? ev.cards.filter(isObj) : [];
      const open = cards.some((c) => c.state === 'open' || c.state === 'back' || c.state === undefined);
      const rs: RequestStatus = str(ev.closed) ? 'closed' : cards.length && !open ? 'answered' : 'pending';
      return request(ev, 'stack', rs, str(ev.title), str(ev.closed));
    }
    default:
      return null;
  }
}

function request(ev: ItemEvent, requestKind: 'ask' | 'done' | 'stack', requestStatus: RequestStatus, title: string | undefined, closedReason?: string): ChatItem {
  // A question waits for the person; a done report and a stack are finished work whatever was picked on them.
  const status: ItemStatus = requestStatus === 'closed' ? 'cancelled' : requestKind === 'ask' && requestStatus === 'pending' ? 'pending' : 'completed';
  return clean({ ...base(ev, 'request', status), requestKind, requestStatus, title: cutText(title ?? '', ITEM_TITLE_MAX).text, closedReason });
}

/** The items of a list of events, each next to its event (an event without one gets none). */
export function withItems<E extends object>(list: E[], o: ToItemOptions = {}): (E & { item?: ChatItem })[] {
  return list.map((ev) => {
    const item = toItem(ev as ItemEvent, o);
    return item ? { ...ev, item } : ev;
  });
}

/** When a task's running turn started, for toItem: Infinity when none runs (every open step was interrupted). */
export function liveSinceOf(task: { busy?: boolean; status?: string; turnStartedAt?: number | null } | null | undefined): number | undefined {
  if (!task) return undefined;
  if (!(task.busy || task.status === 'working')) return Infinity;
  return typeof task.turnStartedAt === 'number' ? task.turnStartedAt : undefined;
}
