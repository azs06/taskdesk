import { cleanDue, cleanRemind } from '../web/todos.ts';

/** Apply the shared part of an issue or card to-do patch. Missing fields stay untouched. */
export function applyDueFields(body: Record<string, unknown>, set: { due?: string | null; remind?: number[] }): string | undefined {
  if ('due' in body) {
    if (body.due === null || body.due === '') set.due = null;
    else {
      const d = cleanDue(body.due);
      if (!d) return 'due must be "YYYY-MM-DD" or "YYYY-MM-DDTHH:MM" (local time).';
      set.due = d;
    }
  }
  if ('remind' in body) set.remind = cleanRemind(body.remind);
}
