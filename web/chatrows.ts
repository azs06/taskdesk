// The chat's rows without building every row again on each update (Chat.tsx `rowsEl`). React skips a subtree whose
// element is the same object as last time, so an older row that shows the same item under the same settings is handed
// back as it was. Pure apart from the cache object the caller keeps (a ref); tested in chatrows.test.ts.
import type { ReactNode } from "react";
import type { ChatItem as Item } from "./chatitems.ts";

/** How many of the last rows are always drawn again: they show the live state (Working, queued, the newest times). */
export const LIVE_TAIL = 40;

export type RowCache = { slow: unknown[]; rows: Map<string, { it: Item; el: ReactNode; stamp?: string }> };
export const newRowCache = (): RowCache => ({ slow: [], rows: new Map() });

const keyOf = (it: Item) => (it.type === "event" ? it.ev.id : it.id);

/** The same item: the same event object, or a tool group of the same tool objects (groups are rebuilt per update). */
export function sameItem(a: Item, b: Item): boolean {
  if (a.type === "event" && b.type === "event") return a.ev === b.ev;
  if (a.type === "tools" && b.type === "tools") return a.id === b.id && a.tools.length === b.tools.length && a.tools.every((t, i) => t === b.tools[i]);
  if (a.type === "turn" && b.type === "turn") return a.id === b.id && a.ms === b.ms && a.items.length === b.items.length && a.items.every((x, i) => sameItem(x, b.items[i]));
  return false;
}

/**
 * The rows for `items`. `slow`: everything the rows read that is the same for all of them (a change draws every row
 * again); `keep`: whether this item's row may be an older copy at all (cards and rows that read live state may not);
 * `stamp`: text the row shows that changes by itself (its "2m" label), so only the rows where it moved on are drawn.
 */
export function cachedRows<T extends Item>(cache: RowCache, items: T[], draw: (it: T) => ReactNode, o: { slow: unknown[]; keep: (it: T) => boolean; tail?: number; stamp?: (it: T) => string }): ReactNode[] {
  if (o.slow.length !== cache.slow.length || o.slow.some((v, i) => !Object.is(v, cache.slow[i]))) {
    cache.rows = new Map();
    cache.slow = o.slow;
  }
  const cut = items.length - (o.tail ?? LIVE_TAIL);
  const next: RowCache["rows"] = new Map();
  const out = items.map((it, i) => {
    const key = keyOf(it);
    const hit = i < cut && o.keep(it) ? cache.rows.get(key) : undefined;
    const stamp = o.stamp?.(it);
    const el = hit && hit.stamp === stamp && sameItem(hit.it, it) ? hit.el : draw(it);
    next.set(key, { it, el, stamp });
    return el;
  });
  cache.rows = next;
  return out;
}
