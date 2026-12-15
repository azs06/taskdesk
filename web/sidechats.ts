/**
 * Side chats (like Conductor's chat tabs): a task can hold more chats, each a session of its own in the same folder
 * (server routes/tasks.ts openSideChat, the agent tool `open_side_chat`). A side chat is a task with `sideOf` set to
 * its main task. The lists show only the main task, with what its side chats need rolled up into its row. On a wide
 * screen they live in the side panel's Side chat tab (one pill each over the side chat shown, App.tsx); the main chat
 * always shows the main task. On a phone the chat shows them as tabs above it (SideTabs.tsx). N opens one, ⇧← / ⇧→
 * move between them.
 */
import { needsYou, type ViewTask } from './view.ts';

export type SideTask = ViewTask & { id: string; createdAt: number; sideOf?: string | null };

/** The main task of a side chat whose main task is still there, else the task itself. */
export function mainOf<T extends SideTask>(t: T, all: readonly T[]): T {
  return (t.sideOf && all.find((x) => x.id === t.sideOf)) || t;
}

/** The side chats a main task shows as tabs, oldest first: the open ones; when the main task is archived, the ones
 *  archived with it too. */
export function sideChatsOf<T extends SideTask>(main: T, all: readonly T[]): T[] {
  return all.filter((x) => x.sideOf === main.id && (x.status !== 'archived' || main.status === 'archived')).sort((a, b) => a.createdAt - b.createdAt);
}

/** Count badges in one pass. Archived parents include archived tabs, just like sideChatsOf. */
export function sideChatCounts(all: readonly SideTask[]) {
  const counts = new Map<string, { open: number; total: number }>();
  for (const t of all) {
    if (!t.sideOf) continue;
    let count = counts.get(t.sideOf);
    if (!count) counts.set(t.sideOf, count = { open: 0, total: 0 });
    count.total++;
    if (t.status !== 'archived') count.open++;
  }
  return (main: SideTask) => counts.get(main.id)?.[main.status === 'archived' ? 'total' : 'open'] ?? 0;
}

/** The main task's row: it needs the person when one of its open side chats does, and works while one works. While
 *  the main chat works, a side chat that only finished (a reply to read) leaves the row in Working; an open card, a
 *  stop, an error or a limit still brings it to Needs you. */
export function rollUp<T extends SideTask>(main: T, sides: readonly T[]): T {
  if (main.status === 'archived' || !sides.length) return main;
  // At work also between a side chat's own turns (status working: before its first turn, the orchestrator deciding).
  const works = (s: T) => s.busy || (s.status === 'working' && !needsYou(s));
  const onlyDone = (s: T) => !s.asking && s.pending === 'done';
  const calls = (s: T) => needsYou(s) && !(works(main) && onlyDone(s));
  if (!main.asking && sides.some(calls)) return { ...main, asking: true };
  if (!needsYou(main) && !works(main) && sides.some(works)) return { ...main, busy: true };
  return main;
}

/** The tasks the lists show: no side chat of a main task that is still there, and each main task rolled up. */
export function forLists<T extends SideTask>(all: readonly T[]): T[] {
  const ids = new Set(all.map((t) => t.id));
  const byMain = new Map<string, T[]>();
  for (const t of all) {
    if (!t.sideOf || !ids.has(t.sideOf) || t.status === 'archived') continue;
    const siblings = byMain.get(t.sideOf);
    if (siblings) siblings.push(t);
    else byMain.set(t.sideOf, [t]);
  }
  return all.filter((t) => !(t.sideOf && ids.has(t.sideOf))).map((t) => rollUp(t, byMain.get(t.id) ?? []));
}

/** The chat ⇧← / ⇧→ move to: the main chat and its side chats in tab order, wrapping around. */
export function stepChat<T extends SideTask>(current: T, all: readonly T[], delta: number): T {
  const main = mainOf(current, all);
  const tabs = [main, ...sideChatsOf(main, all)];
  const i = Math.max(0, tabs.findIndex((x) => x.id === current.id));
  return tabs[(((i + delta) % tabs.length) + tabs.length) % tabs.length];
}

/** What a link to a task opens (a "Side chat opened" row, a parent link): the task itself, a side chat too (as a tab
 *  of its main task), and the list row that stands for it, its main task's. `listed` is what the lists show
 *  (`forLists`): it leaves side chats out, so a link looked up there alone found no side chat and did nothing. */
export function linkTarget<T extends SideTask>(id: string, all: readonly T[], listed: readonly T[]): { open: T; row: T } | null {
  const open = all.find((x) => x.id === id);
  if (!open) return null;
  const main = mainOf(open, all);
  const row = listed.find((x) => x.id === main.id);
  return row ? { open, row } : null;
}

/** The side chat the side panel's Side chat tab shows: the one picked there last (`kept`) while it is still open, else
 *  the newest. None: no open side chat (the tab closes). */
export function shownSide<T extends SideTask>(sides: readonly T[], kept: string | null | undefined): T | null {
  return sides.find((x) => x.id === kept) ?? sides[sides.length - 1] ?? null;
}

/** ⇧← / ⇧→ in the Side chat tab: the previous or next side chat, wrapping around (the main chat stays beside it). */
export function stepSide<T extends SideTask>(sides: readonly T[], current: string | null, delta: number): T | null {
  if (!sides.length) return null;
  const i = Math.max(0, sides.findIndex((x) => x.id === current));
  return sides[(((i + delta) % sides.length) + sides.length) % sides.length];
}

/** A wide screen never shows a side chat in the main chat's place: opening one (an old link, a notification, J/K, the
 *  palette) opens its main task, with the side chat in the side panel's Side chat tab. Null: nothing to move (a main
 *  task, or a side chat whose main task is gone, which shows as a task of its own). */
export function sideRedirect<T extends SideTask>(selected: T | null | undefined, all: readonly T[]): { main: T; side: T } | null {
  if (!selected?.sideOf) return null;
  const main = mainOf(selected, all);
  return main.id === selected.id ? null : { main, side: selected };
}

/** The kept pick per main task (local storage): main id → side chat id. Anything broken reads as none. */
export function readSidePicks(raw: string | null): Record<string, string> {
  try {
    const v = JSON.parse(raw ?? "{}") as unknown;
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === "string").slice(-300));
  } catch {
    return {};
  }
}
