// The subscription chips of the Models page (SubChips.tsx): the order while a chip is dragged or moved with
// ⌥← ⌥→, and the live order of "Most room left" (the same rule as server/fallback.ts roomOf/byRoom). Pure, tested.

/** `ids` with the item at `from` moved to index `to` (clamped). */
export function moveTo<T>(ids: T[], from: number, to: number): T[] {
  if (from < 0 || from >= ids.length) return ids;
  const t = Math.max(0, Math.min(ids.length - 1, to));
  if (t === from) return ids;
  const next = [...ids];
  const [x] = next.splice(from, 1);
  next.splice(t, 0, x);
  return next;
}

/** Where a dragged chip lands: the index of the slot whose centre is nearest the pointer (`slots`: the chips' boxes
 * in their order at the start of the drag, so the target does not jump while the others slide). */
export function dropIndex(slots: { x: number; y: number; w: number; h: number }[], px: number, py: number): number {
  let best = 0;
  let bestD = Infinity;
  slots.forEach((s, i) => {
    // Rows count more than columns: a chip on another line is farther than one beside it.
    const dx = px - (s.x + s.w / 2);
    const dy = (py - (s.y + s.h / 2)) * 2;
    const d = dx * dx + dy * dy;
    if (d < bestD) (bestD = d), (best = i);
  });
  return best;
}

/** Room left of a plan in percent (100 minus its fullest window that has not reset; with several model groups like
 *  Antigravity's Gemini vs Claude and GPT, the group with the most room left, matching vendors.ts providerLimit); null when unknown. */
export function roomOf(windows: { group?: string; pct: number; resetsAt?: number | null }[] | null | undefined, now = Date.now()): number | null {
  const live = (windows ?? []).filter((w) => typeof w.pct === 'number' && !(w.resetsAt && w.resetsAt <= now));
  if (!live.length) return windows?.length ? 100 : null;
  const byGroup = new Map<string, number>();
  for (const w of live) {
    const g = w.group ?? '';
    byGroup.set(g, Math.max(byGroup.get(g) ?? 0, w.pct));
  }
  return Math.max(0, 100 - Math.min(...byGroup.values()));
}

/** Most room first; unknown room after the known ones; ties keep the given order. */
export function byRoom(ids: string[], room: (id: string) => number | null): string[] {
  const r = (id: string) => room(id) ?? -1;
  return ids.map((id, i) => ({ id, i })).sort((a, b) => r(b.id) - r(a.id) || a.i - b.i).map((x) => x.id);
}
