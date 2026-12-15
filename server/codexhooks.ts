// Taskdesk's checks before a Codex tool call (parity with Claude Code's PreToolUse hooks; tests codexhooks.test.ts).
// Codex runs hooks of Claude Code's shape (`hooks.PreToolUse`: matcher, command hooks, the call as JSON on stdin, exit
// 2 refuses with the reason on stderr), but only hooks it was told to trust. Each Codex turn gets one hook in its config,
// kit/hooks/engine-guard.mjs (the Bot's level, then the person's and the project's Claude Code PreToolUse hooks), and
// the CLI's `--dangerously-bypass-hook-trust`, so it runs without a trust prompt nobody could answer in a background
// turn. That trusts the hooks a repository brings (its .codex/hooks.json) the way Claude Code in Taskdesk trusts the
// project's .claude/settings.json. The SDK has no option for the flag: codexas.ts (shared server) and codexlocal.ts
// (this computer) put it after `exec` (or before `app-server`) when TASKDESK_CODEX_HOOKS=1.
// The app-server ignores that flag: a turn there (codexturn.ts) trusts the hooks in its config instead, by their hash
// (`hooks.state."<key>".trusted_hash`, sessionHookTrust), and checks with `hooks/list` that Codex took them as trusted.
import { createHash } from 'node:crypto';

/** The `hooks` part of a Codex turn's config: engine-guard for every tool, with the Bot's level when the task is a Bot. */
type HookList = { matcher: string; hooks: { type: 'command'; command: string; timeout: number }[] }[];

/** `chatContext`: the address a chat task's (WhatsApp) Codex fetches its context from after a compaction. Codex runs
 *  SessionStart hooks with source "compact" like Claude Code and puts their additionalContext into the compacted
 *  session (tested with Codex 0.177.1), so the chat keeps its open threads and last days (chatHooks in runner.ts). */
export function codexHooks(node: string, kit: string, botLevel?: number | null, chatContext?: string): { PreToolUse: HookList; SessionStart?: HookList } {
  const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
  const level = typeof botLevel === 'number' && Number.isFinite(botLevel) ? ` --level ${Math.trunc(botLevel)}` : '';
  const guard: HookList = [{ matcher: '*', hooks: [{ type: 'command', command: `${q(node)} ${q(`${kit}/hooks/engine-guard.mjs`)}${level}`, timeout: 600 }] }];
  if (!chatContext) return { PreToolUse: guard };
  return { PreToolUse: guard, SessionStart: [{ matcher: 'compact', hooks: [{ type: 'command', command: `${q(node)} ${q(`${kit}/hooks/chat-context.mjs`)} ${q(chatContext)}`, timeout: 30 }] }] };
}

export const HOOK_TRUST_FLAG = '--dangerously-bypass-hook-trust';

/** The CLI's argv with the hook-trust flag (on): right after `exec`, or before `app-server` (a turn over the app-server,
 *  codexturn.ts; there it is only a global flag, also in Codex 0.174); unchanged otherwise (pure). */
export function withHookTrust(argv: string[], on: boolean): string[] {
  if (!on || argv.includes(HOOK_TRUST_FLAG)) return argv;
  const i = argv.indexOf('exec');
  if (i >= 0) return [...argv.slice(0, i + 1), HOOK_TRUST_FLAG, ...argv.slice(i + 1)];
  const a = argv.indexOf('app-server');
  return a >= 0 ? [...argv.slice(0, a), HOOK_TRUST_FLAG, ...argv.slice(a)] : argv;
}

/** Codex's name of a hook event in a hook's key and hash ("PreToolUse" → "pre_tool_use"). */
const eventName = (e: string) => e.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

/** The key and hash Codex gives a command hook of a turn's own config (its "session flags"): the key names the event,
 *  the group and the hook; the hash is sha256 of the group's event, matcher and the hook as JSON with sorted keys (its
 *  `currentHash` in `hooks/list`, the same in Codex 0.174 and 0.177; codexhooks.test.ts pins it). */
export function sessionHookTrust(hooks: Partial<Record<string, HookList>>): { key: string; hash: string }[] {
  const out: { key: string; hash: string }[] = [];
  for (const [event, groups] of Object.entries(hooks)) {
    if (!Array.isArray(groups)) continue;
    groups.forEach((g, gi) =>
      g.hooks.forEach((h, hi) => {
        const name = eventName(event);
        const json = JSON.stringify({ event_name: name, hooks: [{ async: false, command: h.command, timeout: h.timeout, type: h.type }], matcher: g.matcher });
        out.push({ key: `/<session-flags>/config.toml:${name}:${gi}:${hi}`, hash: `sha256:${createHash('sha256').update(json).digest('hex')}` });
      }),
    );
  }
  return out;
}
