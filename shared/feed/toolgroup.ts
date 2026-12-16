// The line of a run of tool calls in the chat ("Read 3 files, ran 2 commands and 4 more"), from the item model the
// server sets on each step (act, labelKey, source; web/toolitem.ts). Pure; the phone apps port it (ToolSteps.swift,
// ToolGroups.kt) and all three run shared/feed/toolgroup.cases.json.

import type { LabelPart } from '../items/toolitem.ts';

export type GroupStep = { act?: string; labelKey?: string; source?: { name: string } | null; /** a command the person ran (not a tool call): on their computer or on this one */ ran?: 'you' | 'mac' };

/** Which kind the line names first when two have as many steps (the most steps come first). An integration
 *  ("src:<name>") comes before `tool`. */
export const KIND_ORDER = ['edit', 'create', 'command', 'read', 'search', 'websearch', 'open', 'click', 'type', 'screenshot', 'browser', 'computer', 'agent', 'message', 'skill', 'plan', 'think', 'src', 'tool', 'you', 'mac', 'orchestrator'] as const;

/** One and many of each kind. */
export const KIND_WORDS: Record<string, [string, string]> = {
  edit: ['Edited a file', 'Edited {n} files'],
  create: ['Created a file', 'Created {n} files'],
  command: ['Ran a command', 'Ran {n} commands'],
  read: ['Read a file', 'Read {n} files'],
  search: ['Searched', 'Searched {n} times'],
  websearch: ['Searched the web', 'Searched the web {n} times'],
  open: ['Opened a page', 'Opened {n} pages'],
  click: ['Clicked once', 'Clicked {n} times'],
  type: ['Typed once', 'Typed {n} times'],
  screenshot: ['Took a screenshot', 'Took {n} screenshots'],
  browser: ['Used the browser', 'Used the browser {n} times'],
  computer: ['Used the computer', 'Used the computer {n} times'],
  agent: ['Started a subagent', 'Started {n} subagents'],
  message: ['Messaged a subagent', 'Sent {n} messages to subagents'],
  skill: ['Used a skill', 'Used {n} skills'],
  plan: ['Updated the plan', 'Updated the plan {n} times'],
  think: ['Thought', 'Thought {n} times'],
  tool: ['Used a tool', 'Used {n} tools'],
  you: ['You ran a command', 'You ran {n} commands'],
  mac: ['Ran a command on the computer', 'Ran {n} commands on the computer'],
  orchestrator: ['The orchestrator stepped in', 'The orchestrator stepped in {n} times'],
};
export const MORE_KEY = '{list} and {n} more';
export const SOURCE_KEY = 'Used {name}';

/** The kind a step counts as on the group line. */
export function groupKind(s: GroupStep): string {
  if (s.ran) return s.ran;
  const key = s.labelKey ?? '';
  switch (s.act) {
    case 'edit':
      return key.startsWith('Created') ? 'create' : 'edit';
    case 'web':
      return key.startsWith('Searched') ? 'websearch' : 'open';
    case 'browser':
    case 'computer':
      if (key.startsWith('Clicked')) return 'click';
      if (key.startsWith('Typed')) return 'type';
      if (key.startsWith('Took a screenshot')) return 'screenshot';
      if (s.act === 'browser' && key.startsWith('Opened')) return 'open';
      return s.act;
    case 'agent':
      return key.startsWith('Messaged') ? 'message' : 'agent';
    case 'command':
    case 'read':
    case 'search':
    case 'skill':
    case 'plan':
    case 'orchestrator':
    case 'think':
      return s.act;
    default:
      return s.source?.name ? `src:${s.source.name}` : 'tool';
  }
}

const rank = (kind: string) => KIND_ORDER.indexOf((kind.startsWith('src:') ? 'src' : kind) as (typeof KIND_ORDER)[number]);

/** The phrases of the line (the two kinds with the most steps) and how many steps the rest has. */
export function groupPhrases(steps: GroupStep[]): { parts: LabelPart[]; more: number } {
  const counts = new Map<string, number>();
  for (const s of steps) {
    const k = groupKind(s);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  // Thinking never leads the line while the run did other work too: the work says what happened.
  const kinds = [...counts.keys()].sort((a, b) => Number(a === 'think') - Number(b === 'think') || counts.get(b)! - counts.get(a)! || rank(a) - rank(b));
  const top = kinds.slice(0, 2);
  const parts = top.map((k): LabelPart => {
    if (k.startsWith('src:')) return { key: SOURCE_KEY, vars: { name: k.slice(4) } };
    const n = counts.get(k)!;
    const [singular, plural] = KIND_WORDS[k];
    return n === 1 ? { key: singular } : { key: plural, vars: { n: String(n) } };
  });
  const more = kinds.slice(2).reduce((sum, k) => sum + counts.get(k)!, 0);
  return { parts, more };
}

type Tr = (key: string, vars?: Record<string, string | number>) => string;

/** The group line in the person's language. English lower-cases each phrase after the first ("Read 3 files, ran 2
 *  commands"); German keeps its nouns. */
export function groupText(steps: GroupStep[], tr: Tr, lang: string): string {
  const { parts, more } = groupPhrases(steps);
  const words = parts.map((p, i) => {
    const t = tr(p.key, p.vars);
    return i > 0 && lang === 'en' ? t.charAt(0).toLowerCase() + t.slice(1) : t;
  });
  const list = words.join(', ');
  return more > 0 ? tr(MORE_KEY, { list, n: more }) : list;
}

/** A step's label in the person's language: its key with the vars (and `{sub}`, a label of its own), else the English
 *  label, else the summary or the tool's name (an event from before the item model that no server filled in). */
export function stepLabel(s: { labelKey?: string; labelVars?: Record<string, string>; labelSub?: LabelPart; label?: string; summary?: string; name?: string }, tr: Tr): string {
  if (s.labelKey) {
    const vars: Record<string, string> = { ...(s.labelVars ?? {}) };
    if (s.labelSub) vars.sub = tr(s.labelSub.key, s.labelSub.vars);
    return tr(s.labelKey, vars);
  }
  return s.label || s.summary || s.name || '';
}

/** The text of one line of an opened step (web/toolitem.ts ArgRow): a sub-step's label in the person's language, else
 *  its value. */
export function argLineText(r: { v: string; label?: LabelPart & { sub?: LabelPart } }, tr: Tr): string {
  if (!r.label) return r.v;
  return stepLabel({ labelKey: r.label.key, labelVars: r.label.vars, labelSub: r.label.sub }, tr);
}

/** One line of an opened step as plain text (the shared cases, shared/items/toolargs.cases.json): two spaces per depth, the key,
 *  then two spaces and its text. */
export function argLine(r: { k: string; v: string; d?: number; label?: LabelPart & { sub?: LabelPart } }, tr: Tr): string {
  const t = argLineText(r, tr);
  return '  '.repeat(r.d ?? 0) + r.k + (t ? '  ' + t : '');
}
