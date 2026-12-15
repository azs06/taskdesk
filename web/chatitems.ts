// The chat's rows from a task's events (web and desktop app). Pure, tested in chatitems.test.ts.
//
// Every word the agent writes shows, in full: text before a tool call, before or after a card, long markdown.
// Tool calls are grouped (one line per run of calls, with a chevron to open them). The person's "Steps in the chat"
// (foldItems, web/turnfold.ts) may fold a finished turn's steps and texts before its answer into one line, which opens
// again on a click; the phone apps do the same (TurnFold.swift, TurnFold.kt).
import type { ChatEvent } from './api.ts';
import { answeredBelow } from './dock.ts';
import { foldTurns, type ChatSteps, type FoldRow } from './turnfold.ts';

export type Ev<K extends ChatEvent['kind']> = Extract<ChatEvent, { kind: K }>;
/** A step of a step group: the agent's tool call, a command the person ran from a card, the orchestrator's note. */
export type Tool = Ev<'tool'> | Ev<'command'> | Ev<'orchestrator'>;
export type Item = { type: 'event'; ev: ChatEvent } | { type: 'tools'; id: string; tools: Tool[] };

// Plan bookkeeping and tool loading show as the plan card, not as steps.
export const HIDDEN_TOOLS = new Set(['TodoWrite', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet', 'ToolSearch']);

/** Turn events into chat items: runs of steps (tool calls, the person's commands, orchestrator notes) become one
 *  collapsible line; everything else is one row each. */
export function toItems(events: ChatEvent[], opts: { setupSession?: boolean } = {}): Item[] {
  const items: Item[] = [];
  // An answered card stays where it was while it was open (at the bottom): right above the message that answered
  // it, not up above the text the agent wrote after asking.
  const isReply = (e: ChatEvent) => e.kind === 'user' && e.by !== 'orchestrator' && !e.hidden;
  const held: Item[] = [];
  const hasReplyAfter = (i: number) => events.slice(i + 1).some(isReply);
  const byMsg = answeredBelow(events);
  for (const [i, ev] of events.entries()) {
    if (ev.hidden) continue;
    if (isReply(ev) && held.length) items.push(...held.splice(0));
    if (ev.kind === 'user' && ev.by === 'orchestrator') continue;
    if (ev.kind === 'tool' && HIDDEN_TOOLS.has(ev.name)) continue;
    // The setup session shows no orchestrator notes (it answers there by itself).
    if (ev.kind === 'orchestrator' && opts.setupSession) continue;
    if (ev.kind === 'tool' || ev.kind === 'command' || ev.kind === 'orchestrator') {
      const last = items[items.length - 1];
      if (last?.type === 'tools') last.tools.push(ev);
      else items.push({ type: 'tools', id: ev.id, tools: [ev] });
    } else if (ev.kind === 'ask' && (ev.answered || byMsg.has(ev.id)) && hasReplyAfter(i)) held.push({ type: 'event', ev });
    else items.push({ type: 'event', ev });
  }
  return [...items, ...held];
}

/** A finished turn folded into one line (web/turnfold.ts): the rows it holds, how long it worked, and whether the
 *  person stopped it. */
export type TurnItem = { type: 'turn'; id: string; items: Item[]; ms: number | null; stopped: boolean };
export type ChatItem = Item | TurnItem;

/** What the turn fold reads of an item. */
export function foldRowOf(it: Item): FoldRow {
  if (it.type === 'tools') {
    // The agent's calls give the group's time; a group of only commands the person ran from a card is theirs.
    const calls = it.tools.filter((t) => t.kind === 'tool');
    if (!calls.length) return { id: it.id, kind: 'tools', at: it.tools[0]?.at, end: it.tools[it.tools.length - 1]?.at, by: 'you' };
    return { id: it.id, kind: 'tools', at: calls[0].at, end: calls[calls.length - 1].at };
  }
  const e = it.ev as ChatEvent & { by?: string; act?: string; text?: string; queued?: boolean; cardQ?: unknown };
  const activity = e.kind === 'activity';
  return { id: e.id, kind: e.kind, at: e.at, by: e.by, act: activity ? e.act : undefined, ...((activity && e.act === 'stop') || e.kind === 'assistant' || e.kind === 'status' ? { text: e.text } : {}), queued: !!e.queued, cardQ: !!e.cardQ };
}

/** The chat's items in the person's "Steps in the chat" mode: finished turns folded, or steps left out. */
export function foldItems(items: Item[], o: { mode: ChatSteps; live?: boolean; liveSince?: number | null }): ChatItem[] {
  if (o.mode === 'all') return items;
  return foldTurns(items.map(foldRowOf), o).map((x): ChatItem => (x.type === 'row' ? items[x.i] : { type: 'turn', id: x.id, items: x.rows.map((i) => items[i]), ms: x.ms, stopped: x.stopped }));
}
