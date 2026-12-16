// Which models a person can run: the setup check (/api/setup `models`) and the provider of a new task. Taskdesk works
// without a Claude account too: Codex, OpenRouter, local models (Ollama, LM Studio) or any Anthropic-compatible
// endpoint each count, and Google Antigravity. Claude runs on the Claude Code binary, which must be installed (no Claude login
// needed); OpenRouter, local models and custom endpoints run on it too, or on Taskdesk's own agent loop without it (ownLoop).
import fs from 'node:fs';
import { execFile, execFileSync } from 'node:child_process';
import { claudeConfigured } from './accounts.ts';
import { cleanEnv } from './env.ts';
import { agyBin } from './antigravity.ts';
import { agentSpec } from './acpagents.ts';
import { acpBin } from './acpprobe.ts';
import { accountsOf, baseIdOf, orderedAccountsOf, shownProviders, needsKey, codexBin, engineOf, listProviders, providerStatus, readSharedKeyFor, type Provider } from './providers.ts';
import { getSettings } from './settings.ts';
import { isServer } from './mode.ts';
import { isMultiplayer } from './people.ts';
import { isSubscription, orderSubscriptions, switchModeOf, type SwitchMode } from './fallback.ts';

/** Is the Claude Code binary there (`bin`: an absolute path, or a name on the PATH)? */
export function binInstalled(bin: string): boolean {
  if (bin.startsWith('/')) return fs.existsSync(bin);
  try {
    execFileSync('/bin/sh', ['-c', 'command -v "$1"', '_', bin], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** `claude auth status` (JSON): true or false when the Claude Code CLI says whether its login works, null when it says nothing usable. Pure. */
export function parseAuthStatus(out: string): boolean | null {
  try {
    const j = JSON.parse(out) as { loggedIn?: unknown };
    return typeof j.loggedIn === 'boolean' ? j.loggedIn : null;
  } catch {
    return null;
  }
}

const AUTH_CACHE_OK_MS = 10_000;
const AUTH_CACHE_NO_MS = 2_500;
let authCache: { bin: string; at: number; value: boolean | null } | null = null;
let authGeneration = 0;

/** A browser sign-in completed, so polling or returning to the app should check the new login immediately. */
export function invalidateClaudeLogin() {
  authGeneration += 1;
  authCache = null;
}

/**
 * Does Claude Code's own login work right now (Mac mode)? An account name in ~/.claude.json stays after the token has
 * expired or was revoked, so "configured" is not enough: ask the CLI. Null when it cannot say (an old CLI, no answer):
 * the caller then goes by "configured". Positive answers stay cached for 10 s; negative ones for 2.5 s so the tour's
 * 3 s poll notices a finished browser sign-in right away.
 */
export function claudeLoginWorks(bin: string): Promise<boolean | null> {
  const ttl = authCache?.value === true ? AUTH_CACHE_OK_MS : AUTH_CACHE_NO_MS;
  if (authCache && authCache.bin === bin && Date.now() - authCache.at < ttl) return Promise.resolve(authCache.value);
  const generation = authGeneration;
  return new Promise((resolve) =>
    // The sessions' env (cleanEnv): a CLAUDE_CODE_OAUTH_TOKEN of the service itself (a Claude session that started it)
    // would make the CLI say "logged in" while no session gets that token.
    execFile(bin, ['auth', 'status'], { timeout: 8000, env: cleanEnv() }, (_e, stdout) => {
      const value = parseAuthStatus(String(stdout ?? ''));
      if (generation === authGeneration) authCache = { bin, at: Date.now(), value };
      resolve(value);
    }),
  );
}

/** Without a network call: has the provider what it needs to start (its key, or no key needed)? For the default only. */
export function looksReady(p: Provider, person: string | null): boolean {
  if (p.kind === 'claude') return claudeConfigured(person);
  if (p.kind === 'codex') return !!codexBin();
  if (p.kind === 'antigravity') return !!agyBin();
  if (p.kind === 'acp') {
    const spec = agentSpec(p.agent);
    return !!spec && !!acpBin(spec);
  }
  return !needsKey(p) || !!readSharedKeyFor(p, person).key;
}

/** Has this provider an API key for the person (pay per use)? Single-user Codex also bills OPENAI_API_KEY from the
 *  service's env (codexClient passes it through); on a shared server only the owner's own or shared key counts. */
export const hasApiKey = (p: Provider, person: string | null) => !!readSharedKeyFor(p, person).key || (p.kind === 'codex' && !isMultiplayer() && !!process.env.OPENAI_API_KEY);

/** Is this provider one of the person's subscriptions (Claude, ChatGPT plan, Google plan; fallback.ts)? */
export const subscriptionOf = (p: Provider, person: string | null) => isSubscription(p, hasApiKey(p, person));

/** May Taskdesk move a task to this provider by itself (the person's switch per account; default: subscriptions auto, the rest ask first)? */
export const switchModeFor = (p: Provider, person: string | null): SwitchMode => switchModeOf(baseIdOf(p.id), subscriptionOf(p, person), getSettings(person).fallback);

/** The same, for accounts: an account follows its agent's switch unless it has its own. */
export const autoSwitchOf = (p: Provider, person: string | null): boolean => {
  const own = getSettings(person).fallback.modes?.[p.id];
  return (own ?? switchModeFor(p, person)) === 'auto';
};

/** Every provider's effective switch mode (the person's setting, else the default: subscription auto, the rest ask first), for the lists. */
export const switchModes = (person: string | null, providers: Provider[] = listProviders()): Record<string, SwitchMode> =>
  Object.fromEntries(subscriptionsShown(person, providers).map((p) => [p.id, switchModeFor(p, person)]));

/**
 * All the person's providers in their one order (Settings › AI providers: their own order, then Claude, OpenAI,
 * Google, Grok, the rest by name), accounts of an agent following it. Subscriptions and API keys alike; not checked for readiness.
 */
export function providersInOrder(person: string | null, providers: Provider[] = listProviders()): Provider[] {
  return subscriptionsShown(person, providers).flatMap((p) => orderedAccountsOf(p.id, person, providers));
}

/** The providers Taskdesk may move a task to by itself (switch `auto`), in the person's order. Not checked for readiness. */
export function subscriptionsFor(person: string | null, providers: Provider[] = listProviders()): Provider[] {
  return providersInOrder(person, providers).filter((a) => autoSwitchOf(a, person));
}

/** The person's providers as the lists show them: one per agent (an agent's further accounts follow it in
 *  providersInOrder, in the person's account order), every kind, in the one order. Old orders that name an account count for its agent. */
export function subscriptionsShown(person: string | null, providers: Provider[] = listProviders()): Provider[] {
  const s = getSettings(person);
  return orderSubscriptions(shownProviders(providers), s.fallback.order.map(baseIdOf));
}

/** The account the person picked by hand ("Use for new chats") while it still exists and has what it needs to start. */
export function preferredProvider(person: string | null, providers: Provider[] = listProviders()): Provider | null {
  const pref = getSettings(person).preferredAccount;
  if (!pref) return null;
  const id = pref.agent === 'claude' ? 'claude' : pref.account;
  const p = providers.find((x) => x.id === id);
  return p && looksReady(p, person) ? p : null;
}

/** The first subscription that looks ready (no network call), for Automatic's start; null when the person has none. */
export function firstSubscription(person: string | null, providers: Provider[] = listProviders()): Provider | null {
  const pref = preferredProvider(person, providers);
  if (pref && (subscriptionOf(pref, person) || autoSwitchOf(pref, person))) return pref;
  return subscriptionsFor(person, providers).find((p) => looksReady(p, person)) ?? null;
}

/**
 * Where an automatic task starts until its router picks (runner.ts routeStart, which may move it to another
 * subscription with room): the person's first ready subscription, on its strong model (Claude: Opus; others: their
 * default until the pick). Null when the person has no ready subscription (then no Automatic).
 */
export function autoStart(person: string | null, providers: Provider[] = listProviders()): { provider: string; model: string } | null {
  const p = firstSubscription(person, providers);
  return p ? { provider: p.id, model: p.kind === 'claude' ? 'opus' : '' } : null;
}

/**
 * The provider a new task starts on when none was picked: the one the person made default (⇧A), else their manual
 * account pick ("Use for new chats"), else their first ready subscription (their order), else the first other provider
 * that has what it needs. No vendor comes first by itself. The first provider when nothing fits (the task then says what is missing).
 */
export function defaultProvider(person: string | null, providers: Provider[] = listProviders()): { provider: string; model?: string } {
  const use = getSettings(person).use;
  if (use && providers.some((p) => p.id === use.provider)) return use;
  const pref = preferredProvider(person, providers);
  if (pref) return { provider: pref.id };
  const sub = firstSubscription(person, providers);
  if (sub) return { provider: sub.id };
  const other = providers.find((p) => looksReady(p, person));
  return { provider: (other ?? providers[0]).id };
}

/**
 * Where a short question without a task goes (askSmall: the To-dos tidy, the Auto place) when there is no Claude login:
 * the person's default provider when it is another one and ready, else the first other ready one. null: none (Claude
 * stays the one to ask, or nothing answers).
 */
export function smallAskProvider(person: string | null, providers: Provider[] = listProviders()): { provider: string; model?: string } | null {
  const use = defaultProvider(person, providers);
  const p = providers.find((x) => x.id === use.provider);
  if (p && p.kind !== 'claude' && looksReady(p, person)) return use;
  const other = [...subscriptionsFor(person, providers), ...providers].find((x) => x.kind !== 'claude' && looksReady(x, person));
  return other ? { provider: other.id } : null;
}

/** Is at least one provider ready for this person, and which (names, for the setup check). */
export async function modelsReady(person: string | null, claudeBin: string): Promise<{ ready: boolean; which: string[] }> {
  const installed = binInstalled(claudeBin);
  const which = await Promise.all(
    listProviders().map(async (p) => {
      // Providers on the Claude Code engine need it (without it the loop-capable ones run on the loop engine instead).
      if (engineOf(p) === 'claude' && !installed) return null;
      if (p.kind === 'claude') {
        // Server mode judges its tokens itself (rejected ones drop out).
        if (isServer()) return claudeConfigured(person) ? p.name : null;
        // Local mode: ask the CLI directly, so a finished browser sign-in is detected even before ~/.claude.json has
        // oauthAccount (or with Console/SSO), and a stale oauthAccount without a working login does not count.
        const works = await claudeLoginWorks(claudeBin);
        if (works === true) return p.name;
        if (works === false) return null;
        return claudeConfigured(person) ? p.name : null;
      }
      const s = await providerStatus(p, person).catch(() => null);
      return s?.ready ? p.name : null;
    }),
  );
  const names = which.filter((n): n is string => !!n);
  return { ready: names.length > 0, which: names };
}
