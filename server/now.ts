// The "Now" line of a working task: what the agent does right now, from its plan (TodoWrite, or TaskCreate/TaskUpdate)
// or else its last step (in present tense, web/toolitem.ts nowItem). Shown in the task lists and the header on the web
// and the phones. Pure, tested in now.test.ts.
import type { ChatEvent } from './store.ts';
import { applyPlan, isPlanTool, planOf, type PlanItem } from '../web/plan.ts';
import { nowItem, type LabelPart } from '../web/toolitem.ts';

export { applyPlan, isPlanTool, planOf, type PlanItem };

/** The working line. `text` is English (old apps show it); a step's line also carries its i18n `key` with `vars`
 *  (+ `sub`, a label inside it), so each app shows it in the person's language (web/toolitem.ts nowItem). A plan
 *  step's words are the agent's own: no key. */
export type Now = { text: string; key?: string; vars?: Record<string, string>; sub?: LabelPart; step?: number; of?: number };

type ToolEv = Extract<ChatEvent, { kind: 'tool' }>;


/** The Now line from the plan (its item in progress, "step n of m") or else the last step. */
export function nowOf(plan: PlanItem[] | null, last: ToolEv | null): Now | null {
  if (plan?.length) {
    const i = plan.findLastIndex((p) => p.status === 'in_progress');
    if (i >= 0) return { text: (plan[i].activeForm || plan[i].content).slice(0, 120), step: i + 1, of: plan.length };
  }
  if (last) {
    const done = plan?.filter((p) => p.status === 'completed').length;
    return { ...nowItem(last), ...(plan?.length ? { step: Math.min((done ?? 0) + 1, plan.length), of: plan.length } : {}) };
  }
  return null;
}

/** The open to-dos of the newest done card. */
export function openTodosOf(events: ChatEvent[]): { i: number; text: string; due?: string; remind?: number[]; group?: string; agentTask?: string }[] {
  const done = events.findLast((e): e is Extract<ChatEvent, { kind: 'done' }> => e.kind === 'done' && !(e as { hidden?: boolean }).hidden);
  return (done?.todos ?? []).flatMap((t, i) => (t.done ? [] : [{ i, text: t.text, ...(t.due ? { due: t.due } : {}), ...(t.remind?.length ? { remind: t.remind } : {}), ...(t.group ? { group: t.group } : {}), ...(t.agentTask ? { agentTask: t.agentTask } : {}) }]));
}

/** The ticked to-dos of the newest done card, with when they were ticked (`at`, 0 when it is not known), so a
 *  misclick can be undone from "Your to-dos" › Done. */
export function doneTodosOf(events: ChatEvent[]): { i: number; text: string; at: number }[] {
  const done = events.findLast((e): e is Extract<ChatEvent, { kind: 'done' }> => e.kind === 'done' && !(e as { hidden?: boolean }).hidden);
  return (done?.todos ?? []).flatMap((t, i) => (t.done ? [{ i, text: t.text, at: t.doneAt ?? 0 }] : []));
}
