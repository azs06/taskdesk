/** The "New" divider in a chat (like Claude's): where the messages start that came in since the person last looked at
 *  the task on this device. The time is kept per task in local storage (`seen:<task id>`, the newest event's time when
 *  the person left the task or hid the window); the divider sits above the first item after it that is not the
 *  person's own, and stays put while the chat is open. Pure parts; tested in newmark.test.ts. */

type Ev = { id: string; at?: number; kind: string; by?: string; hidden?: unknown };
type ItemLike = { type: string; ev?: Ev; tools?: Ev[]; items?: ItemLike[] };

const first = (it: ItemLike): Ev | undefined => it.ev ?? it.tools?.[0] ?? (it.items?.[0] ? first(it.items[0]) : undefined);
const own = (e: Ev) => e.kind === "user" && (!e.by || e.by === "person");

/** Index of the item the divider goes above, or -1: no time saved yet (first visit), nothing new, or only the
 *  person's own messages came after it. */
export function newMarkIndex(items: ItemLike[], seenAt: number | null | undefined): number {
  if (seenAt == null) return -1;
  return items.findIndex((it) => {
    const e = first(it);
    return !!e && (e.at ?? 0) > seenAt && !own(e);
  });
}

/** The time to save when the person leaves: the newest event's time (the server's clock, like `seenAt`). */
export function seenNow(events: Ev[] | undefined, before: number | null | undefined): number | null {
  let max = before ?? null;
  for (const e of events ?? []) if (typeof e.at === "number" && (max == null || e.at > max)) max = e.at;
  return max;
}

const key = (taskId: string) => `seen:${taskId}`;
export function readSeen(taskId: string): number | null {
  try {
    const v = Number(localStorage.getItem(key(taskId)));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}
export function saveSeen(taskId: string, at: number | null): void {
  if (at == null) return;
  try {
    localStorage.setItem(key(taskId), String(at));
  } catch {
    /* private mode */
  }
}
