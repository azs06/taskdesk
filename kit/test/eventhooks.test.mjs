import test from 'node:test'
import assert from 'node:assert/strict'
import { updateEventHooks } from '../lib/eventhooks.mjs'

test('reinstall and removal preserve unrelated commands, matchers and settings', () => {
  const other = { command: 'other' }
  const settings = { theme: 'dark', hooks: {
    Stop: [{ matcher: '*', hooks: [other, { command: 'ours' }] }],
    Notification: [{ hooks: [other] }],
  } }
  const events = [['Stop'], ['PreToolUse', 'AskUserQuestion', 'start']]
  const ours = h => h.command === 'ours'
  const make = mode => ({ command: 'ours', mode })
  updateEventHooks(settings, events, ours, make)
  updateEventHooks(settings, events, ours, make)
  assert.deepEqual(settings.hooks.Stop, [{ matcher: '*', hooks: [other] }, { hooks: [make()] }])
  assert.deepEqual(settings.hooks.PreToolUse, [{ matcher: 'AskUserQuestion', hooks: [make('start')] }])
  updateEventHooks(settings, events, ours, null)
  assert.deepEqual(settings, { theme: 'dark', hooks: {
    Stop: [{ matcher: '*', hooks: [other] }],
    Notification: [{ hooks: [other] }],
  } })
  const empty = {}
  updateEventHooks(empty, events, ours, make)
  updateEventHooks(empty, events, ours, null)
  assert.deepEqual(empty, {})
})
