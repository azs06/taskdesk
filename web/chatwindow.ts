// The chat draws a window of its newest rows, not the whole chat (Chat.tsx). A Bot's chat can hold 20,000+ events,
// 2,600+ rows and 100,000 DOM nodes; drawing them all blocked the window for seconds when the chat opened, and every
// change that makes the browser restyle the page (a modal menu, a class on <body>) cost about 1.5 s on top. Older rows
// come when the person scrolls near the top, the "Show earlier" row is clicked, a quote jumps to them or ⌘F searches.

/** Rows in the first frame of a chat that opens (the rest of the window follows right after). */
export const FIRST_PAINT = 60;
/** Rows a chat draws once it is open. */
export const WINDOW = 300;
/** Rows each step up adds (scrolling near the top, "Show earlier"). */
export const MORE = 300;
/** How close to the top (px) the person scrolls before the next rows come. */
export const NEAR_TOP = 1500;
/** A "new since you looked" line further back than this many rows does not widen the window (it would draw them all). */
export const MARK_REACH = 1000;
/** Rows that may come in on top of the window before it shrinks back to its size (liveCount). */
export const TRIM = 200;
/** Rows drawn above a row the chat jumps to, so it does not sit at the very edge of what is drawn. */
const ABOVE = 20;

/** How many rows to draw once the chat is open: the window, widened to the "new" line when it is close enough. */
export function openCount(total: number, markIndex: number): number {
  const toMark = markIndex >= 0 ? total - markIndex + 1 : 0;
  return Math.min(total, Math.max(WINDOW, toMark <= MARK_REACH ? toMark : 0));
}

/** How many rows to draw while rows come in. `count`: the window; `since`: rows added since it was set; `stuck`: the
 *  person is at the bottom. New rows widen the window instead of pushing its oldest row out: a first row removed made
 *  the browser restyle every row below it (sibling rules like `div + div`), ~10 ms per live event in a long chat. After
 *  TRIM such rows, at the bottom, the window goes back to its size in one step (`reset`: start counting again). */
export function liveCount(count: number, since: number, stuck: boolean): { draw: number; reset: boolean } {
  if (since <= 0) return { draw: count, reset: since < 0 };
  if (stuck && since >= TRIM) return { draw: count, reset: true };
  return { draw: count + since, reset: false };
}

/** The next count after a step up (scroll near the top, "Show earlier"). */
export function moreCount(count: number, total: number): number {
  return Math.min(total, count + MORE);
}

/** The count that draws row `index` (and a few above it). */
export function countFor(index: number, total: number, count: number): number {
  if (index < 0) return count;
  return Math.min(total, Math.max(count, total - index + ABOVE));
}

/** Whether the person scrolled close enough to the top for the next rows. */
export function wantsMore(scrollTop: number, count: number, total: number): boolean {
  return count < total && scrollTop < NEAR_TOP;
}

type Row = { type: 'event'; ev: { id: string } } | { type: 'tools'; id: string; tools: { id: string }[] } | { type: 'turn'; id: string; items: Row[] };

const holds = (it: Row, id: string): boolean =>
  it.type === 'event' ? it.ev.id === id : it.type === 'tools' ? it.id === id || it.tools.some((t) => t.id === id) : it.id === id || it.items.some((x) => holds(x, id));
const firstOf = (it: Row): string | undefined => (it.type === 'event' ? it.ev.id : it.type === 'tools' ? it.tools[0]?.id ?? it.id : it.items[0] ? firstOf(it.items[0]) : it.id);

/** The index of the row that holds event `id` (a message, or a tool call inside a run of tool calls); -1 if none. */
export function rowOf(items: readonly Row[], id: string): number {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (holds(it, id)) return i;
  }
  return -1;
}

/** The id of a chat's first row (its first event, or a run's first tool call), to notice rows put in front of it. */
export function firstId(items: readonly Row[]): string | undefined {
  const it = items[0];
  return it ? firstOf(it) : undefined;
}

/** How many rows came in front of the row that was first (`first`, firstId): an older page put before the chat. The
 *  drawn window keeps its newest rows then, instead of growing by the whole page (liveCount counts growth as new rows). */
export function grownInFront(items: readonly Row[], first: string | undefined): number {
  if (!first || firstId(items) === first) return 0;
  const at = rowOf(items, first);
  return at > 0 ? at : 0;
}
