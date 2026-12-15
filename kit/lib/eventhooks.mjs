// Replace only this feature's commands. Preserve other commands and their matchers.
export function updateEventHooks(s, events, ours, makeHook) {
  s.hooks ??= {}
  for (const [event] of events) {
    const groups = (s.hooks[event] ?? [])
      .map(g => ({ ...g, hooks: (g.hooks ?? []).filter(h => !ours(h)) }))
      .filter(g => g.hooks.length)
    if (groups.length) s.hooks[event] = groups
    else delete s.hooks[event]
  }
  if (makeHook) {
    for (const [event, matcher, mode] of events) {
      s.hooks[event] ??= []
      s.hooks[event].push(matcher ? { matcher, hooks: [makeHook(mode)] } : { hooks: [makeHook(mode)] })
    }
  }
  if (!Object.keys(s.hooks).length) delete s.hooks
}
