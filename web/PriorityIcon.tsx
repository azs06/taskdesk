// Small priority icon shared by the sidebar To-dos list (Todos.tsx) and the full To-dos page (Issues.tsx), kept out of
// Issues.tsx so the full page loads on demand. The marks themselves live in icons.tsx.
import { useT } from "./i18n.ts";
import { priorityMark } from "./icons.tsx";
import { PRIORITY_NAMES } from "./issues.ts";

export function PriorityIcon({ p }: { p: number }) {
  const tr = useT();
  if (p === 1) return priorityMark("urgent", tr("Urgent"));
  if (!p) return priorityMark("none", tr("No priority"));
  return priorityMark("bars", tr(PRIORITY_NAMES[p] ?? "No priority"), 5 - p);
}
