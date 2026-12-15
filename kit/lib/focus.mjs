// Focus (optional): the Claude desktop app comes to the front whenever a session needs you. Claude Code
// hooks in ~/.claude/settings.json run hooks/focus-claude.sh when a turn ends (Stop), a tool needs
// approval (PermissionRequest), Claude sends a notification (Notification), and before it asks a
// question or wants a plan approved (PreToolUse on AskUserQuestion|ExitPlanMode). The script opens the
// app on that very session (claude://code/continue), and does nothing while Claude is already in front.
// Every session, also background ones. Off by default.
import { updateEventHooks } from './eventhooks.mjs'
import path from 'node:path'
import { HOME, KIT, readJson, writeJson } from './util.mjs'

const SETTINGS = path.join(HOME, '.claude', 'settings.json')
const SCRIPT = path.join(KIT, 'hooks', 'focus-claude.sh')
// Earlier hand-made copies of the same hook are taken over (replaced by the kit's) too.
const ours = h => typeof h?.command === 'string' && h.command.includes('focus-claude.sh')
const hook = () => ({ type: 'command', command: `'${SCRIPT}'`, timeout: 5, async: true })
const EVENTS = [
  ['Stop', undefined],
  ['Notification', undefined],
  ['PermissionRequest', '*'],
  ['PreToolUse', 'AskUserQuestion|ExitPlanMode'],
]

/** Adds (on) or removes (off) the focus hooks; anything else in hooks stays as it is. */
export function applyFocus(on) {
  const s = readJson(SETTINGS, {})
  updateEventHooks(s, EVENTS, ours, on ? hook : null)
  writeJson(SETTINGS, s, { mode: 0o644 })
  return on ? 'desktop app comes to the front when a session needs you' : 'focus hooks off'
}

export function focusState() {
  const hooks = readJson(SETTINGS, {}).hooks ?? {}
  const found = EVENTS.filter(([e]) => (hooks[e] ?? []).some(g => (g.hooks ?? []).some(ours)))
  return found.length === EVENTS.length ? 'on' : found.length ? 'partly' : 'off'
}
