// Awake (optional): the Mac stays awake, lid closed too, while any Claude Code session is working, and
// sleeps normally again afterwards. Claude Code hooks in ~/.claude/settings.json run hooks/lid-awake.sh:
// busy on UserPromptSubmit and every PreToolUse, idle when a turn ends (Stop, and StopFailure when it
// ends in an error such as the usage limit), end on SessionEnd. The script switches
// `pmset disablesleep`, which needs a sudoers rule for exactly that call. Off by default.
import fs from 'node:fs'
import os from 'node:os'
import { updateEventHooks } from './eventhooks.mjs'
import path from 'node:path'
import { HOME, KIT, readJson, tryRun, writeJson } from './util.mjs'

const SETTINGS = path.join(HOME, '.claude', 'settings.json')
const SCRIPT = path.join(KIT, 'hooks', 'lid-awake.sh')
const STATE_DIR = path.join(HOME, '.claude', 'awake')
const SUDOERS = '/etc/sudoers.d/pmset-awake'
// Earlier hand-made copies of the same hook are taken over (replaced by the kit's) too.
const ours = h => typeof h?.command === 'string' && h.command.includes('lid-awake.sh')
const hook = mode => ({ type: 'command', command: `'${SCRIPT}' ${mode}`, timeout: 10 })
const EVENTS = [
  ['UserPromptSubmit', undefined, 'busy'],
  ['PreToolUse', '*', 'busy'],
  ['Stop', undefined, 'idle'],
  ['StopFailure', undefined, 'idle'],
  ['SessionEnd', undefined, 'end'],
]

const sudoersRule = () =>
  `${os.userInfo().username} ALL=(root) NOPASSWD: /usr/bin/pmset -a disablesleep 1, /usr/bin/pmset -a disablesleep 0`
const sudoersReady = () => tryRun('sudo', ['-n', '-l', '/usr/bin/pmset', '-a', 'disablesleep', '1']).ok

/** The one-time command that allows the hook to switch sleep, or null when it is already allowed. */
export function sudoersHint() {
  if (sudoersReady()) return null
  return `echo '${sudoersRule()}' | sudo tee ${SUDOERS} >/dev/null && sudo chmod 440 ${SUDOERS} && sudo visudo -cf ${SUDOERS}`
}

/** Adds (on) or removes (off) the awake hooks; anything else in hooks stays as it is. */
export function applyAwake(on) {
  if (on && process.platform !== 'darwin') return 'awake: macOS only, not set up'
  const s = readJson(SETTINGS, {})
  updateEventHooks(s, EVENTS, ours, on ? hook : null)
  writeJson(SETTINGS, s, { mode: 0o644 })
  if (!on) allowSleep()
  return on ? 'Mac stays awake (lid closed too) while a session works' : 'awake hooks off, sleep allowed'
}

// Turning it off must not leave sleep disabled from the last busy session.
function allowSleep() {
  fs.rmSync(STATE_DIR, { recursive: true, force: true })
  tryRun('sudo', ['-n', '/usr/bin/pmset', '-a', 'disablesleep', '0'])
}

/** Re-checks the markers (drops those of ended or crashed sessions) and switches sleep to match.
 * The background sync job calls it, so sleep comes back even when no session runs any hook. */
export function recheckAwake() {
  if (process.platform !== 'darwin' || awakeState() === 'off' || !fs.existsSync(STATE_DIR)) return
  tryRun('/usr/bin/lockf', ['-k', '-t', '10', path.join(STATE_DIR, '.lock'), SCRIPT, 'recompute'])
}

export function awakeState() {
  const hooks = readJson(SETTINGS, {}).hooks ?? {}
  const found = EVENTS.filter(([e]) => (hooks[e] ?? []).some(g => (g.hooks ?? []).some(ours)))
  return found.length === EVENTS.length ? 'on' : found.length ? 'partly' : 'off'
}
