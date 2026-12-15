// The agent's step list: Claude Code's built-in TaskCreate/TaskUpdate (TodoWrite in older CLIs), read from the
// task's tool events on the server only (Task.plan and Task.now, server/store.ts syncPlan, server/now.ts); the web and
// the phone apps show Task.plan (the steps above the reply box and in the details panel). Pure, tested in plan.test.ts.

export type PlanStatus = 'pending' | 'in_progress' | 'completed';
/** `at`: when the step last moved on (1, 2, 3, …): taken up, then again when done. Orders the shown list. */
export type PlanItem = { id: string; content: string; activeForm?: string; status: PlanStatus; at?: number };
/** What these rules read of a chat event. */
export type PlanEvent = { kind: string; name?: string; input?: unknown; result?: unknown; hidden?: unknown; by?: unknown };

const PLAN_TOOLS = new Set(['TodoWrite', 'TaskCreate', 'TaskUpdate']);
export const isPlanTool = (name: string) => PLAN_TOOLS.has(name);

const statusOf = (s: unknown): PlanStatus | null => (s === 'completed' || s === 'in_progress' || s === 'pending' ? s : null);

/** Applies one tool event to a plan (null: no plan yet). */
export function applyPlan(plan: PlanItem[] | null, ev: PlanEvent): PlanItem[] | null {
  if (ev.kind !== 'tool' || !ev.name || !isPlanTool(ev.name) || ev.hidden) return plan;
  let input: Record<string, unknown>;
  try {
    input = JSON.parse(typeof ev.input === 'string' ? ev.input : '');
  } catch {
    return plan;
  }
  if (ev.name === 'TodoWrite') {
    if (!Array.isArray(input.todos)) return plan;
    return (input.todos as Record<string, unknown>[]).map((t, i) => ({
      id: String(i + 1),
      content: String(t.content ?? ''),
      ...(typeof t.activeForm === 'string' ? { activeForm: t.activeForm } : {}),
      status: statusOf(t.status) ?? 'pending',
    }));
  }
  if (ev.name === 'TaskCreate') {
    // Claude Code numbers the steps of a session 1, 2, 3, … ("Task #3 created"); without the result yet, the next one.
    const last = Math.max(0, ...(plan ?? []).map((p) => Number(p.id) || 0));
    const id = (typeof ev.result === 'string' ? ev.result.match(/#(\d+)/)?.[1] : undefined) ?? String(last + 1);
    // A new list: a new session starts again at #1, and a list that is all done makes room for the next one.
    const fresh = !plan?.length || id === '1' || plan.every((p) => p.status === 'completed');
    const item: PlanItem = {
      id,
      content: String(input.subject ?? input.description ?? '').trim(),
      ...(typeof input.activeForm === 'string' ? { activeForm: input.activeForm } : {}),
      status: 'pending',
    };
    return [...(fresh ? [] : plan!.filter((p) => p.id !== id)), item];
  }
  if (!plan) return plan;
  const id = String(input.taskId ?? '');
  if (input.status === 'deleted') return plan.filter((p) => p.id !== id);
  const status = statusOf(input.status);
  // A step that moves on (taken up, or done) gets the next number: done steps then line up in the order they were
  // finished, steps in progress in the order they were taken up.
  const next = Math.max(0, ...plan.map((p) => p.at ?? 0)) + 1;
  return plan.map((p) =>
    p.id !== id
      ? p
      : {
          ...p,
          ...(status ? { status } : {}),
          ...(status && status !== 'pending' && status !== p.status ? { at: next } : {}),
          ...(typeof input.subject === 'string' && input.subject.trim() ? { content: input.subject.trim() } : {}),
          ...(typeof input.activeForm === 'string' ? { activeForm: input.activeForm } : {}),
        },
  );
}

/** The steps as progress reads: the done ones in the order they were finished, then the ones in progress, then the
 *  open ones in the order the agent made them. A step done later (also one added later) never sits below the step
 *  still running, and no done step sits below an open one. */
export function workOrder(plan: PlanItem[]): PlanItem[] {
  const by = (status: PlanStatus) => plan.filter((p) => p.status === status).sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity));
  return [...by('completed'), ...by('in_progress'), ...plan.filter((p) => p.status === 'pending')];
}

/** Tool calls after a message of the person without any change to the list: the agent went on to other work. */
export const STALE_AFTER_MESSAGE = 5;
/** Tool calls without any change to a list that still has open steps: the agent no longer follows it. */
export const STALE_AFTER = 50;

/** The current step list of a chat in work order (null: none, or none the agent still follows). Only what is true shows:
 *  - a done card (report_done) closes the list: its open steps count as done, and the next TaskCreate starts a new one;
 *  - a list with open steps that the agent stopped updating (other work after the person's next message, or a long
 *    stretch of work without a single update) is no longer shown, until the agent updates it again (`stale: true`
 *    keeps it, for the reminder to the agent). */
export function planOf(events: readonly PlanEvent[], opts: { stale?: boolean } = {}): PlanItem[] | null {
  let plan: PlanItem[] | null = null;
  let message = false; // the person wrote after the last change of the list
  let work = 0; // tool calls since the last change of the list (since that message, when there is one)
  for (const ev of events) {
    if (ev.hidden) continue;
    if (ev.kind === 'tool' && ev.name && isPlanTool(ev.name)) {
      plan = applyPlan(plan, ev);
      message = false;
      work = 0;
    } else if (ev.kind === 'done') {
      if (plan?.some((p) => p.status !== 'completed')) plan = plan.map((p) => ({ ...p, status: 'completed' }));
    } else if (ev.kind === 'user' && ev.by === 'person') {
      if (!message) work = 0;
      message = true;
    } else if (ev.kind === 'tool') work++;
  }
  if (!plan?.length) return null;
  const open = plan.some((p) => p.status !== 'completed');
  if (open && !opts.stale && work >= (message ? STALE_AFTER_MESSAGE : STALE_AFTER)) return null;
  return workOrder(plan);
}

/** Steps show only when they help: two or more. */
export const showPlan = (plan: PlanItem[] | null): plan is PlanItem[] => !!plan && plan.length >= 2;

/** The step in progress (the newest one started, else the first open one) and the counts, for one line. */
export function planHead(plan: PlanItem[]): { done: number; of: number; current: PlanItem | null; index: number } {
  const done = plan.filter((p) => p.status === 'completed').length;
  let index = plan.findLastIndex((p) => p.status === 'in_progress');
  if (index < 0) index = plan.findIndex((p) => p.status !== 'completed');
  return { done, of: plan.length, current: index >= 0 ? plan[index] : null, index };
}

/** The words of a step: what it does right now while in progress (activeForm), else its name. */
export const stepText = (p: PlanItem) => (p.status === 'in_progress' && p.activeForm ? p.activeForm : p.content);
