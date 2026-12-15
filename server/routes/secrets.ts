// Settings › Passwords and keys › Keys (server/secrets.ts, docs/secrets.md): the keys programs and agents use, in the person's vaults.
//   GET  /api/secrets                 { secrets, vaults, devices, move }: every secret (never a value) with its level,
//                                     check, last use and "Used by", and the keys a connector needs that are not
//                                     stored yet (`missing: true`, "No value yet")
//   GET  /api/secrets/needs           { secrets, connectors, total }: what needs the person (the shared badge)
//   POST /api/secrets/set             { name, service?, value, title?, level? }: a new value (or a new secret)
//   POST /api/secrets/delete          { name, service? }: into its vault's archive
//   POST /api/secrets/level           { name, service?, level }: into the person's vault of that level
//   POST /api/secrets/reveal          { name, service? }: the value of a "Fills at once" secret
//   POST /api/secrets/check           { name, service? }: one cheap request with it (a free one), kept on the secret
//   POST /api/secrets/title           { name, service?, title }
// Who: the person. Their agents may list and set (the same as `taskdesk secret set`); deleting, another level and
// revealing stay the person's own clicks (reveal never for agents, never from this server itself).
import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Router } from './router.ts';
import { json, readBody, route } from './router.ts';
import { personOf } from '../requestperson.ts';
import { byAgent } from '../ctx.ts';
import { getPerson, isMultiplayer } from '../people.ts';
import { fromThisMachine } from '../identity.ts';
import { broadcast } from '../store.ts';
import { hasDevice, openSecretValue, putItem, storedVaults } from '../pwstore.ts';
import { DEFAULT_SERVICE, KIT_OWN, allSecrets, checkName, checkSecretNow, checkableSecret, findSecret, putSecret, removeSecret, serverSecret, setSecretLevel } from '../secrets.ts';
import { connectorKeys, usageFor } from '../secretusage.ts';
import { moveStateOf } from '../secretmigrate.ts';
import { lastLogins, refreshLogins } from '../logins.ts';
import { kitText } from '../kit.ts';

const AGENT_OK = new Set(['set']);
const ROOT = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));

/** A key changed: the connectors' state reads its keys too (the shared count), so it is read again first. */
const changed = (p: string) => {
  const tell = () => broadcast({ type: 'secrets', ...(p ? { person: p } : {}) });
  const who = isMultiplayer() ? getPerson(p) : undefined;
  if (!who) return tell();
  void refreshLogins(who, { notify: false }).catch(() => null).finally(tell);
};

export type SecretRow = {
  id: string;
  name: string;
  service: string;
  title: string;
  level: 'free' | 'approval' | 'never' | null;
  vault: string | null;
  vaultName: string | null;
  missing?: true;
  updatedAt?: number;
  createdAt?: number;
  check?: { ok: boolean | null; at: number; detail?: string };
  lastUse?: { at: number; by: string; task?: string; taskTitle?: string };
  usedBy: { kind: string; label: string; to: string; id?: string }[];
  checkable: boolean;
  /** Taskdesk itself uses it (a provider, voice, a messenger) and cannot open it at this level. */
  serverCannot?: true;
  from?: string;
  /** The move found another value for it in an older store (`from`): the person picks one (a new value settles it). */
  conflict?: { at: number; from: string };
};

/** Every secret of the person, and the ones a connector waits for. */
export async function rowsOf(person: string): Promise<SecretRow[]> {
  const usage = await usageFor(person);
  const rows: SecretRow[] = allSecrets(person).map(({ vault, item }) => {
    const m = item.secret!;
    const usedBy = usage(m.service, m.name);
    const serverSide = usedBy.some((u) => u.kind !== 'connector');
    return {
      id: `${m.service}/${m.name}`,
      name: m.name,
      service: m.service,
      title: item.title,
      level: vault.level,
      vault: vault.slug,
      vaultName: vault.name,
      updatedAt: item.updatedAt,
      createdAt: item.createdAt,
      ...(m.check ? { check: m.check } : {}),
      ...(m.lastUse ? { lastUse: m.lastUse } : {}),
      usedBy,
      checkable: checkableSecret(person, vault, item),
      ...(serverSide && vault.level !== 'free' ? { serverCannot: true as const } : {}),
      ...(m.from ? { from: m.from } : {}),
      ...(m.conflict ? { conflict: m.conflict } : {}),
    };
  });
  // A key a connector needs, stored nowhere (not in the vaults, not in an older store): "No value yet".
  const have = new Set(rows.map((r) => r.id));
  for (const c of await connectorKeys(person)) {
    for (const k of c.keys) {
      if (have.has(k)) continue;
      const [service, ...rest] = k.split('/');
      const name = rest.join('/');
      if (service !== DEFAULT_SERVICE || KIT_OWN.has(name) || serverSecret(person, name)) continue;
      have.add(k);
      rows.push({ id: k, name, service, title: name, level: null, vault: null, vaultName: null, missing: true, usedBy: usage(service, name), checkable: false });
    }
  }
  return rows;
}

/** The shared count of what needs the person (Passwords, Secrets, Connectors), each thing once: a connector that broke
 *  (also for a key it misses) counts under Connectors; a secret counts when it needs the person itself (its check
 *  failed, Taskdesk uses it at a level it cannot open, or the move found another value for it) and no broken connector counts it already. */
export async function needsOf(person: string): Promise<{ secrets: number; connectors: number; total: number }> {
  const rows = await rowsOf(person).catch(() => [] as SecretRow[]);
  const broken = new Set((lastLogins(person)?.broken ?? []).filter((b) => b.kind === 'connector').map((b) => b.name));
  // The page's own "Needs you" (same rule as web/secretlist.ts partOf); the shared total counts a connector's key once.
  const needs = rows.filter((r) => r.missing || r.check?.ok === false || r.serverCannot || r.conflict);
  const onlyHere = needs.filter((r) => !r.usedBy.some((u) => u.kind === 'connector' && u.id && broken.has(u.id))).length;
  return { secrets: needs.length, connectors: broken.size, total: onlyHere + broken.size };
}

/** After a key is stored: connectors that waited for it connect (the kit's apply, as the person). */
function applyKit(person: string) {
  if (isMultiplayer()) {
    const p = getPerson(person);
    if (p) void kitText(p, ['apply']).catch(() => '');
    return;
  }
  execFile(process.execPath, [path.join(ROOT, 'kit/bin/taskdesk'), 'apply'], { timeout: 60_000 }, () => {});
}

export function register(router: Router) {
  router.add(async (ctx, req, res, url) => {
    const { parts, method } = route(req, url);
    if (parts[0] !== 'api' || parts[1] !== 'secrets' || parts.length > 3) return false;
    const p = personOf(ctx);
    if (p === null) return json(res, 403, { error: 'Forbidden' });
    const what = parts[2];
    try {
      if (method === 'GET' && !what) {
        return json(res, 200, {
          secrets: await rowsOf(p),
          vaults: storedVaults(p).map((v) => ({ slug: v.slug, name: v.name, level: v.level })),
          devices: hasDevice(p),
          move: moveStateOf(p) ?? null,
        });
      }
      if (method === 'GET' && what === 'needs') return json(res, 200, await needsOf(p));
      if (method !== 'POST' || !what) return json(res, 404, { error: 'Not found' });
      if (byAgent(ctx) && !AGENT_OK.has(what)) return json(res, 403, { error: 'Only the person does that, in Settings › Passwords and keys › Keys. Agents store keys with `taskdesk secret set`.' });
      if (what === 'reveal' && isMultiplayer() && fromThisMachine(req)) return json(res, 403, { error: 'Secrets are shown in the app only.' });
      const body = await readBody(req);
      const { name, service } = checkName(body.name, body.service);
      switch (what) {
        case 'set': {
          const level = body.level === 'approval' || body.level === 'never' ? body.level : undefined;
          const f = putSecret(p, { name, service, value: body.value, title: body.title, ...(level ? { level } : {}) });
          changed(p);
          applyKit(p);
          return json(res, 200, { ok: true, created: f.created, vault: f.vault.name, level: f.vault.level });
        }
        case 'delete':
          if (!removeSecret(p, name, service)) return json(res, 404, { error: `No secret ${name}.` });
          changed(p);
          return json(res, 200, { ok: true });
        case 'level': {
          const f = setSecretLevel(p, name, service, body.level);
          changed(p);
          return json(res, 200, { ok: true, vault: f.vault.name, level: f.vault.level });
        }
        case 'reveal': {
          const f = findSecret(p, name, service);
          if (!f) return json(res, 404, { error: `No secret ${name}.` });
          if (f.vault.level !== 'free') return json(res, 403, { error: `${name} opens only on your phone or computer (${f.vault.name}).` });
          return json(res, 200, { value: openSecretValue(p, f.vault.slug, f.item.id) ?? '' });
        }
        case 'check': {
          const c = await checkSecretNow(p, name, service);
          changed(p);
          return json(res, 200, c);
        }
        case 'title': {
          const f = findSecret(p, name, service);
          if (!f) return json(res, 404, { error: `No secret ${name}.` });
          putItem(p, f.vault.slug, { id: f.item.id, title: body.title });
          changed(p);
          return json(res, 200, { ok: true });
        }
        default:
          return json(res, 404, { error: 'Not found' });
      }
    } catch (e) {
      return json(res, 400, { error: (e as Error).message });
    }
  });
}
