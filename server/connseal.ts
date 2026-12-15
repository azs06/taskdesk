// Sealed connectors (docs/security-model.md "Connectors that ask you" and its design section "Connector sign-ins: the
// device mints the access token", kit/docs/connectors.md "Levels"). A connector at
// "Asks you" keeps its sign-in on the server only sealed to the person's devices, exactly like a Passwords vault at
// "Asks you" (pwstore.ts): its credential (the kit's export, kit/lib/credseal.mjs: OAuth tokens, a Google or
// Microsoft token file) is an item of the person's vault that asks (secrets.ts CRED_SERVICE), whose key only their
// devices hold, each its own copy (the phone apps, the computer's logins key). The kit then deletes its clear copies.
//
//   seal       "Asks you" set, or a new sign-in at "Asks you" (also one from before this change: `sealWaiting` on every
//              read of the person's connectors, logins.ts): export, store at "Asks you" (only the vault's public key is
//              needed), its own keys follow to "Asks you" unless a connector that does not ask uses them too, then
//              the kit drops the clear copies. Idempotent: nothing in the clear, nothing to do.
//   (Being replaced, TAS-519: an approval no longer opens the sign-in for the server; the approving device refreshes it
//   itself and hands over only a short-lived access token. The design is in docs/security-model.md.)
//   approve    a task's request of the connector (vault.ts) is linked to a key request (sitelogins.ts, kind
//              `secret`) for the credential and those keys: any one of the person's devices approves it with Face ID
//              or Touch ID and hands over the vault's token; the values go into that approval's memory (vault.ts
//              `tokens`), the key request ends at once (`used`), and the gateway gets them for that approval only.
//   renew      a token the connector renewed during the approval comes back from the gateway (`resealFromKit`) and is
//              sealed again at once; the approval goes on with it.
//   unseal     "Fills at once": the same approval on a device, for Taskdesk itself (`unsealConnector`); then the kit
//              writes the credential back in the clear and the item goes.
//   locked     no linked device can open it any more (all removed): the connector needs a new sign-in ("Sign in
//              again"); nothing recovers it.
//
// The record of what was sealed (<data>/connseal.json: per person, connector → the keys moved with it) holds no secret.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, broadcast } from './store.ts';
import { getPerson } from './people.ts';
import type { KitPerson } from './kit.ts';
import { kitText } from './kit.ts';
import { CRED_SERVICE, findSecret, secretsVault, setSecretLevel } from './secrets.ts';
import { type StoredVault, createVault, deleteItem, hasDevice, putItem, storedVaults } from './pwstore.ts';
import { isSealed } from './sealed.ts';
import { type Cred, type Grant, approve, deny, end, fail, getGrant, grantsOf, kitAccountId, onGrantChange, renewCred, setKitAsk, setLinker, tokenOk } from './vault.ts';
import { type LoginGrant, boxFor, computersOf, endLogin, getLoginGrant, loginGrantsOf, onLoginGrantChange, phoneKeyOf, requestSecret, takeSecretValues, vaultsOf } from './sitelogins.ts';
import { setAside } from './setaside.ts';

/** Why "Asks you" is not offered to a person without a device (the level form, the level route). */
export const NO_DEVICE = '“Asks you” keeps the sign-in sealed to your devices: set up the phone app or this computer first (Settings › Passwords and keys › Your devices).';
/** A sealed sign-in no linked device opens any more. */
export const LOCKED = 'Sign in again: its sign-in was sealed to devices that are no longer linked';
/** The task id of an unseal request (the person's own, from Settings › Connectors). */
const UNSEAL = 'connector-level:';

/** keys: the connector's keys moved to "Asks you" with it; cred: a sign-in item was sealed (a connector with keys only
 *  has none); def: what the connector was when sealed (kit/lib/credseal.mjs defOf), for a key-only one. */
type Rec = { keys: string[]; cred?: boolean; def?: string; at: number };
const FILE = () => path.join(DATA_DIR, 'connseal.json');
function load(): Record<string, Record<string, Rec>> {
  try {
    const j = JSON.parse(fs.readFileSync(FILE(), 'utf8'));
    if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('not an object');
    return j;
  } catch (e) {
    // Only a missing file is a first start; a file that does not read is kept aside, not saved over.
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') setAside(FILE(), e);
    return {};
  }
}
function save(all: Record<string, Record<string, Rec>>) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(`${FILE()}.tmp`, JSON.stringify(all), { mode: 0o600 });
  fs.renameSync(`${FILE()}.tmp`, FILE());
}
const recOf = (person: string, name: string): Rec | undefined => load()[person]?.[name];
function setRec(person: string, name: string, rec: Rec | null) {
  const all = load();
  if (rec) (all[person] ??= {})[name] = rec;
  else if (all[person]) {
    delete all[person][name];
    if (!Object.keys(all[person]).length) delete all[person];
  }
  save(all);
}

/** The sealed credential's item, or null. */
export const credItem = (person: string, name: string) => findSecret(person, name, CRED_SERVICE);

/** Which of the person's devices can open a vault that asks now (its release copy sealed to the key the server has). */
export function opensOn(person: string, slug: string): ('phone' | 'computer')[] {
  const cfg = vaultsOf(person).find((v) => v.slug === slug && v.tier === 'request');
  if (!cfg) return [];
  const phone = phoneKeyOf(person);
  // Any one of the person's computers that holds its own box (each computer is a device of its own).
  const onComputer = computersOf(person).some((m) => !!boxFor(cfg.sealedComputers, m.publicKey));
  return [...(phone && cfg.sealed && isSealed(cfg.sealed, phone.publicKey) ? (['phone'] as const) : []), ...(onComputer ? (['computer'] as const) : [])];
}

/** What an approval of the connector opens: its sign-in item and its keys at "Asks you" (vault, item, name). */
function itemsOf(person: string, name: string): { vault: string; id: string; name: string }[] {
  const rec = recOf(person, name);
  if (!rec) return [];
  const it = rec.cred ? credItem(person, name) : null;
  const keys = rec.keys.flatMap((k) => {
    const f = findSecret(person, k);
    return f && f.vault.level === 'approval' ? [{ vault: f.vault.slug, id: f.item.id, name: k }] : [];
  });
  return [...(it && it.vault.level === 'approval' ? [{ vault: it.vault.slug, id: it.item.id, name: `${name} sign-in` }] : []), ...keys];
}

/** A connector's seal: none (the kit keeps its sign-in), sealed (a device opens it), locked (no device does, or its
 *  sign-in is gone). */
export function sealOf(person: string, name: string): 'none' | 'sealed' | 'locked' {
  const rec = recOf(person, name);
  if (!rec) return 'none';
  const items = itemsOf(person, name);
  if (rec.cred && !items.some((i) => i.name === `${name} sign-in`)) return 'locked';
  return items.length && items.every((i) => opensOn(person, i.vault).length) ? 'sealed' : 'locked';
}

/** The connector's request that waits for its unseal (Fills at once), if any. */
export const unsealing = (person: string, name: string): LoginGrant | undefined => loginGrantsOf(person).find((g) => g.taskId === `${UNSEAL}${name}` && (g.state === 'pending' || g.state === 'approving'));

type Exported = { bundle: Cred | null; hash?: string; keys?: string[]; shared?: string[]; def?: string };
const locks = new Map<string, Promise<unknown>>();
/** One at a time per person and connector (two reads of the page at once). */
const busy = (person: string, name: string) => locks.has(`${person}\n${name}`);
function once<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const had = locks.get(key) as Promise<T> | undefined;
  if (had) return had;
  const p = fn().finally(() => locks.delete(key));
  locks.set(key, p);
  return p;
}

/** The vault a sign-in is sealed into: the person's keys that ask them, unless no linked device opens it any more
 *  (all replaced): then another one that opens, or a new one. */
function credVault(person: string): StoredVault {
  const keys = secretsVault(person, 'approval');
  if (opensOn(person, keys.slug).length) return keys;
  const open = storedVaults(person).find((x) => x.level === 'approval' && opensOn(person, x.slug).length);
  if (open) return open;
  let name = 'Keys (asks you)';
  for (let i = 2; storedVaults(person).some((x) => x.name.toLowerCase() === name.toLowerCase()); i++) name = `Keys (asks you) ${i}`;
  return createVault(person, { name, level: 'approval' });
}

/** Hooks for tests: the kit run as the person, and the gateway's kept answers. */
type Io = { kit: (p: KitPerson, args: string[], stdin?: string) => Promise<string>; prime: (person: string, name: string) => Promise<void> };
let io: Io = {
  kit: (p, args, stdin) => kitText(p, args, stdin === undefined ? {} : { stdin }),
  prime: async (person, name) => (await import('./vaultmcp.ts')).primeTools(person, name),
};
export const _setIo = (x: Partial<Io>) => (io = { ...io, ...x });

/**
 * Seals what the connector keeps in the clear now: its sign-in and its own keys. Returns `sealed`, `nothing` (nothing
 * here to seal) or `no-device` (the person has none: it stays as it is).
 */
export function sealConnector(p: KitPerson, name: string): Promise<'sealed' | 'nothing' | 'no-device'> {
  return once(`${p.id}\n${name}`, async () => {
    if (!hasDevice(p.id)) return 'no-device';
    // Its tool list while it can still answer (before the export: a renewal it causes is in what is sealed); a task
    // sees the tools without an approval from what the gateway keeps.
    await io.prime(p.id, name).catch(() => {});
    const out = JSON.parse(await io.kit(p, ['cred', 'export', name])) as Exported;
    const own = (out.keys ?? []).filter((k) => !(out.shared ?? []).includes(k) && findSecret(p.id, k));
    if (!out.bundle && !own.length) return 'nothing';
    if (out.bundle) {
      const value = JSON.stringify(out.bundle);
      const had = credItem(p.id, name);
      // Only in a vault that asks and that a linked device opens (a copy anywhere else goes for good).
      if (had && had.vault.level === 'approval' && opensOn(p.id, had.vault.slug).length) putItem(p.id, had.vault.slug, { id: had.item.id, value });
      else {
        if (had) deleteItem(p.id, had.vault.slug, had.item.id, false);
        putItem(p.id, credVault(p.id).slug, { kind: 'secret', title: `${name} sign-in`, value, secret: { name, service: CRED_SERVICE } }, undefined, Date.now(), true);
      }
    }
    // Its own keys follow (a key another connector that does not ask uses stays where it is).
    const moved: string[] = [];
    for (const k of own) {
      const f = findSecret(p.id, k)!;
      if (f.vault.level === 'free') setSecretLevel(p.id, k, f.item.secret!.service, 'approval');
      if (findSecret(p.id, k)?.vault.level === 'approval') moved.push(k);
    }
    const had = recOf(p.id, name);
    setRec(p.id, name, { keys: moved, cred: !!out.bundle || (!!had?.cred && !!credItem(p.id, name)), ...(out.def ? { def: out.def } : {}), at: Date.now() });
    // The kit drops its clear copies, only while they are still what was sealed (a new sign-in in between stays and is
    // sealed next time), and marks it sealed once nothing is left in the clear.
    await io.kit(p, ['cred', 'drop', name, ...(out.hash ? ['--hash', out.hash] : [])]);
    return 'sealed';
  });
}

/** Key-only connectors whose keys are all shared: nothing to seal; not asked again for an hour (each read). */
const nothing = new Map<string, number>();

/**
 * On every read of the person's connectors (logins.ts): what is in the clear at "Asks you" is sealed (a new sign-in,
 * or one from before sealing: one path for every install). Without a device it stays, and a seal that no longer opens
 * is forgotten so the clear one is used. A connector renamed while sealed takes its seal along (`moveSeal`); a seal
 * the kit no longer has (the connector removed, its level set in a terminal) is forgotten. Returns whether anything
 * changed.
 */
export async function sealWaiting(p: KitPerson, rows: { name: string; level?: string; clear?: boolean; sealed?: boolean; protected?: unknown; was?: string[] }[]): Promise<boolean> {
  let changed = false;
  // Renamed while sealed (kit renameConnector): its seal moves to the new name before anything is forgotten.
  for (const c of rows) {
    if (!c.sealed || !c.was?.length || busy(p.id, c.name)) continue;
    const from = [...c.was].reverse().find((n) => n !== c.name && recOf(p.id, n) && !rows.some((r) => r.name === n) && !busy(p.id, n));
    if (from && moveSeal(p.id, from, c.name)) changed = true;
  }
  for (const name of Object.keys(load()[p.id] ?? {})) {
    const row = rows.find((c) => c.name === name);
    if (busy(p.id, name) || (row && (row.sealed || row.clear))) continue;
    // A move that waits (busy) never loses the sign-in: a name a sealed connector had is kept.
    if (rows.some((c) => c.sealed && c.was?.includes(name))) continue;
    forget(p.id, name);
    changed = true;
  }
  for (const c of rows) {
    if (c.protected || c.level !== 'approval' || !c.clear) continue;
    if (!hasDevice(p.id)) {
      if (recOf(p.id, c.name) && !busy(p.id, c.name)) (forget(p.id, c.name), (changed = true));
      continue;
    }
    const key = `${p.id}\n${c.name}`;
    if ((nothing.get(key) ?? 0) > Date.now()) continue;
    try {
      const r = await sealConnector(p, c.name);
      if (r === 'sealed') changed = true;
      if (r === 'nothing') nothing.set(key, Date.now() + 3600_000);
    } catch (e) {
      console.log(`[connseal] ${p.id || 'single'}: ${c.name} not sealed: ${(e as Error).message}`);
    }
  }
  return changed;
}

/**
 * Moves a seal to the connector's new name: the record first (both names have it), then the sign-in item's name,
 * then the old record goes. Each step can run again, so one cut short is finished on the next read; the item is
 * never deleted, only renamed (its sealed value is tied to its id, not its name).
 */
export function moveSeal(person: string, from: string, to: string): boolean {
  const rec = recOf(person, from);
  if (!rec) return false;
  if (!recOf(person, to)) setRec(person, to, rec);
  const it = credItem(person, from);
  if (it && !credItem(person, to)) putItem(person, it.vault.slug, { id: it.item.id, title: `${to} sign-in`, secret: { name: to, service: CRED_SERVICE } }, undefined, Date.now(), true);
  setRec(person, from, null);
  return true;
}

/** Forgets a seal (its item goes for good): a new sign-in in the clear replaced it. */
function forget(person: string, name: string) {
  const it = credItem(person, name);
  if (it) deleteItem(person, it.vault.slug, it.item.id, false);
  setRec(person, name, null);
}

/** The connector was removed or signed in again elsewhere: its seal goes. */
export const dropSeal = (person: string, name: string) => recOf(person, name) && forget(person, name);

// ---------- approvals ----------

const modeText = (g: Pick<Grant, 'mode'>) => (g.mode === 'write' ? 'read and write' : 'read only');

/** The key request a connector's task request waits for (vault.ts `request`), or null (no linked device). */
function link(g: Grant): string | null {
  if (!g.account.startsWith('kit_')) return null;
  const name = g.account.slice(4);
  const seal = sealOf(g.person, name);
  if (seal === 'locked') throw new Error(`${name}: ${LOCKED} (Settings › Connectors).`);
  if (seal === 'sealed') {
    const [first, ...more] = itemsOf(g.person, name);
    const lg = requestSecret({ person: g.person, taskId: g.taskId, taskTitle: g.taskTitle, reason: g.reason, item: first, more, site: `${name} (${modeText(g)})`, minutes: g.minutes });
    return lg.id;
  }
  // Unsealable connector at "Asks you" (e.g. github, or key-only with only shared keys):
  // ask every linked device (computer Touch ID + phone Face ID) via the person's "Asks you" vault.
  if (!hasDevice(g.person)) return null;
  const v = credVault(g.person);
  if (!opensOn(g.person, v.slug).length) return null;
  const label = `${name} (${modeText(g)})`;
  const lg = requestSecret({ person: g.person, taskId: g.taskId, taskTitle: g.taskTitle, reason: g.reason, item: { vault: v.slug, id: '', name: label }, site: label, minutes: g.minutes });
  return lg.id;
}

/** The credential from an approval's values: the bundle (none for a connector with keys only), its keys by name, and
 *  what the connector was when sealed (the gateway refuses it for a connector changed since). */
function credOf(person: string, name: string, vals: Map<string, { name: string; value: string }>): Cred | null {
  const rec = recOf(person, name);
  if (!rec) return null;
  const it = rec.cred ? credItem(person, name) : null;
  const raw = it && vals.get(it.item.id)?.value;
  if (rec.cred && !raw) return null;
  const bundle = raw ? (JSON.parse(raw) as Cred) : { v: 1 };
  const keys: Record<string, string> = {};
  for (const [id, v] of vals) if (id !== it?.item.id) keys[v.name] = v.value;
  return { ...bundle, ...(!bundle.def && rec.def ? { def: rec.def } : {}), ...(Object.keys(keys).length ? { keys } : {}) };
}

function onKeyRequest(lg: LoginGrant) {
  if (lg.kind !== 'secret' || lg.state === 'pending' || lg.state === 'approving' || lg.endedBy === 'used') return;
  if (lg.taskId.startsWith(UNSEAL)) return void finishUnseal(lg);
  const linked = grantsOf(lg.person).filter((g) => g.linked === lg.id);
  // A key request of its own (`taskdesk secret get`): not a connector's.
  if (!linked.length) return;
  const waiting = linked.filter((g) => g.state === 'pending');
  if (lg.state === 'active') {
    // The values leave the key request at once, also when nobody waits for them any more.
    const vals = takeSecretValues(lg.id);
    for (const g of waiting) {
      try {
        const name = g.account.replace(/^kit_/, '');
        if (recOf(g.person, name)) {
          const cred = vals && credOf(g.person, name, vals);
          if (cred) approve(g.person, g.id, undefined, undefined, undefined, cred);
          else fail(g.person, g.id, 'The sign-in could not be opened.');
        } else if (vals) {
          approve(g.person, g.id, undefined, undefined, undefined, undefined, true);
        } else {
          fail(g.person, g.id, 'The approval could not be verified.');
        }
      } catch (e) {
        fail(g.person, g.id, (e as Error).message);
      }
    }
    return;
  }
  for (const g of waiting) {
    if (lg.state === 'denied') deny(g.person, g.id);
    else if (lg.endedBy === 'error') fail(g.person, g.id, lg.error ?? 'The approval failed.');
    else end(g.person, g.id);
  }
}

/** A task request that closes (denied on the phone, ended with the task) closes its open key request too. */
function onTaskRequest(g: Grant) {
  if (!g.linked || g.state === 'pending' || g.state === 'active') return;
  const lg = getLoginGrant(g.linked);
  if (lg && (lg.state === 'pending' || lg.state === 'approving')) endLogin(lg.person, lg.id);
}

/**
 * A renewed sign-in from the gateway during an approval (kitlink.ts /kitapi/connector/reseal): only with that
 * approval's own token (only the gateway has it; also for a short while after the approval ended, when its server
 * stops). It is sealed again at once (the vault's public key is enough) and the approval goes on with it.
 */
export function resealFromKit(person: string, body: Record<string, unknown>): void {
  const name = typeof body.name === 'string' ? body.name : '';
  const g = typeof body.grant === 'string' ? getGrant(body.grant) : undefined;
  const cred = body.cred as Cred | undefined;
  if (!g || g.person !== person || g.account !== kitAccountId(name) || !cred || typeof cred !== 'object' || typeof body.token !== 'string' || !tokenOk(g.id, body.token)) throw new Error('No such approval.');
  const { keys: _k, ...bundle } = cred;
  const it = credItem(person, name);
  if (!it || it.vault.level !== 'approval') throw new Error(`${name} is not sealed.`);
  renewCred(g.id, body.token, cred);
  putItem(person, it.vault.slug, { id: it.item.id, value: JSON.stringify(bundle) });
}

// ---------- back to "Fills at once" ----------

/** Asks one of the person's devices to open the sign-in for Taskdesk itself: on approval it goes back to the kit in
 *  the clear (`finishUnseal`). Returns the request. */
export function unsealConnector(p: KitPerson, name: string): LoginGrant {
  if (sealOf(p.id, name) !== 'sealed') throw new Error(`${name}'s sign-in is not sealed to a device that is linked now.`);
  const had = unsealing(p.id, name);
  if (had) return had;
  const [first, ...more] = itemsOf(p.id, name);
  const lg = requestSecret({ person: p.id, taskId: `${UNSEAL}${name}`, taskTitle: 'Settings › Connectors', reason: `${name} to “Fills at once”: its sign-in goes back to the server, readable by it`, item: first, more, site: `${name} (Fills at once)`, minutes: 5 });
  void import('./push.ts').then((m) => m.notifyVault(p.id || null, `${name} to Fills at once?`, 'Its sign-in goes back to the server, readable by it. Approve with Face ID or Touch ID.', lg.id)).catch(() => {});
  broadcast({ type: 'logins', person: p.id });
  return lg;
}

/** The approval came: the kit gets it back in the clear, then the sealed copies go (never the other way round). */
async function finishUnseal(lg: LoginGrant) {
  const name = lg.taskId.slice(UNSEAL.length);
  const p = getPerson(lg.person) as KitPerson | undefined;
  const vals = lg.state === 'active' ? takeSecretValues(lg.id) : null;
  if (!p || !vals) return void broadcast({ type: 'logins', person: lg.person });
  await once(`${lg.person}\n${name}`, async () => {
    const rec = recOf(lg.person, name);
    const it = rec?.cred ? credItem(lg.person, name) : null;
    const raw = it ? vals.get(it.item.id)?.value : undefined;
    if (!rec || (rec.cred && !raw)) return;
    try {
      // "Fills at once" first: from then on no read seals it again, and the kit drops its sealed mark.
      await io.kit(p, ['level', name, 'free']);
      if (raw) {
        try {
          await io.kit(p, ['cred', 'import', name], raw);
        } catch (e) {
          // Nothing written: it stays sealed, at "Asks you".
          await io.kit(p, ['level', name, 'approval']).catch(() => {});
          throw e;
        }
      }
      // Its keys back to "Fills at once" with it (their values came with the approval): the new copy first.
      for (const k of rec.keys) {
        const f = findSecret(lg.person, k);
        const v = [...vals.values()].find((x) => x.name === k)?.value;
        if (!f || f.vault.level !== 'approval' || !v) continue;
        putItem(lg.person, secretsVault(lg.person, 'free').slug, { kind: 'secret', title: f.item.title, value: v, secret: { name: k, service: f.item.secret!.service } });
        deleteItem(lg.person, f.vault.slug, f.item.id, false);
      }
      if (it) deleteItem(lg.person, it.vault.slug, it.item.id, false);
      setRec(lg.person, name, null);
      setKitAsk(lg.person, name, false);
      void import('./mcp.ts').then((m) => m.forgetPersonServers(lg.person)).catch(() => {});
    } catch (e) {
      console.log(`[connseal] ${lg.person || 'single'}: ${name} not unsealed: ${(e as Error).message}`);
    }
  });
  broadcast({ type: 'logins', person: lg.person });
}

setLinker(link);
onLoginGrantChange((lg, change) => {
  if (change === 'decided') onKeyRequest(lg);
});
onGrantChange(onTaskRequest);
