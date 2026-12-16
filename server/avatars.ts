// Profile pictures of the people of a shared server (multiplayer). Each person has one of three:
//   - "sso": the picture of their sign-in account (Google, GitHub), which `tailscale serve` names in the
//     Tailscale-User-Profile-Pic header of their own requests. Taskdesk fetches it once and keeps a copy, so the
//     apps load it from Taskdesk itself (no request to Google from every client, works on every network).
//   - "upload": a picture the person chose in Settings › Profile (the app makes it small first).
//   - none: the apps draw the initial in the person's colour (the default while neither picture is known).
// Files in <data>/avatars/: <id>.img (the picture) and index.json (what each person picked, the source URL, a version
// for the apps' cache). Single-user Taskdesk never uses this.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './store.ts';

export const AVATAR_DIR = path.join(DATA_DIR, 'avatars');
const INDEX = path.join(AVATAR_DIR, 'index.json');
const ID = /^[a-z0-9][a-z0-9-]{0,62}$/;
/** The largest picture kept (an upload is made 256 px by the app; a sign-in picture is about 10 KB). */
export const MAX_BYTES = 1024 * 1024;
/** Where the apps load a picture: outside /api/, since an <img> cannot send the x-taskdesk header (index.ts). */
export const AVATAR_PATH = '/avatar/';
export const PIC_HEADER = 'tailscale-user-profile-pic';
/** Hosts whose pictures Taskdesk fetches: the sign-in providers' picture servers, nothing else (no requests to
 *  addresses a header could name inside the network). */
const SSO_HOSTS = [/^[a-z0-9-]+\.googleusercontent\.com$/, /^avatars\.githubusercontent\.com$/];
const RETRY_MS = 60 * 60 * 1000;

export type AvatarMode = 'sso' | 'upload' | 'initials';
// 'initials' is only what avatarState reports while no picture is known; nobody picks it.
type Entry = {
  /** What the person picked; unset: the sign-in picture when there is one. */
  mode?: AvatarMode;
  /** The kind of picture in <id>.img and its source. */
  type?: string;
  has?: 'sso' | 'upload';
  /** The sign-in picture's address the last request named, and when it was fetched or last tried. */
  sso?: string;
  ssoAt?: number;
  /** The first hex digits of the picture's SHA-256. */
  h?: string;
  v: number;
};
type Index = Record<string, Entry>;

function readIndex(): Index {
  try {
    const raw = JSON.parse(fs.readFileSync(INDEX, 'utf8'));
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch {
    return {};
  }
}
function writeIndex(ix: Index) {
  fs.mkdirSync(AVATAR_DIR, { recursive: true, mode: 0o700 });
  const tmp = `${INDEX}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(ix, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, INDEX);
}
const fileOf = (id: string) => path.join(AVATAR_DIR, `${id}.img`);

/** The kind of image these bytes are (PNG, JPEG, WebP, GIF), else null. Pure, for tests. */
export function imageType(b: Buffer): string | null {
  if (b.length < 12) return null;
  if (b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG') return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (b.toString('latin1', 0, 4) === 'GIF8') return 'image/gif';
  return null;
}

/** True for an https address on one of the sign-in providers' picture hosts. Pure, for tests. */
export function ssoUrlAllowed(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && !u.username && !u.password && (u.port === '' || u.port === '443') && SSO_HOSTS.some((h) => h.test(u.hostname));
  } catch {
    return false;
  }
}

/** Which picture shows for this entry, or null for the initials. Pure, for tests. */
export function shown(e: Entry | undefined): 'sso' | 'upload' | null {
  if (!e?.has) return null;
  const mode = e.mode ?? 'sso';
  return mode === e.has ? e.has : null;
}

/** The address the apps load a person's picture from, or undefined (draw the initials). */
export function avatarUrl(id: string): string | undefined {
  const e = readIndex()[id];
  return shown(e) ? `${AVATAR_PATH}${id}?v=${e.v}${e.h ? `-${e.h}` : ''}` : undefined;
}

/** The people list of /api/me and /api/people with each one's picture. */
export function withAvatars<T extends { id: string }>(people: T[]): (T & { avatar?: string })[] {
  const ix = readIndex();
  return people.map((p) => {
    const e = ix[p.id];
    return shown(e) ? { ...p, avatar: `${AVATAR_PATH}${p.id}?v=${e!.v}${e!.h ? `-${e!.h}` : ''}` } : p;
  });
}

/** The picture's bytes and kind, or null. */
export function avatarFile(id: string): { type: string; data: Buffer } | null {
  if (!ID.test(id)) return null;
  const e = readIndex()[id];
  if (!shown(e) || !e!.type) return null;
  try {
    return { type: e!.type, data: fs.readFileSync(fileOf(id)) };
  } catch {
    return null;
  }
}

/** Which sign-in provider a sign-in picture's address belongs to, so Settings can say where it comes from
 *  ("Use your GitHub picture"). Only the hosts of SSO_HOSTS are ever stored. Pure, for tests. */
export function ssoProvider(raw: string | undefined): 'GitHub' | 'Google' | undefined {
  if (!raw || !ssoUrlAllowed(raw)) return undefined;
  const host = new URL(raw).hostname;
  return host === 'avatars.githubusercontent.com' ? 'GitHub' : host.endsWith('.googleusercontent.com') ? 'Google' : undefined;
}

/** What Settings shows: the person's pick, whether a sign-in picture is known, where it comes from (`from`: GitHub or
 *  Google) and the current address. */
export function avatarState(id: string) {
  const e = readIndex()[id];
  const from = ssoProvider(e?.sso);
  return { mode: (e?.mode ?? (e?.has === 'upload' ? 'upload' : e?.has === 'sso' ? 'sso' : 'initials')) as AvatarMode, sso: !!e?.sso, ...(from ? { from } : {}), url: avatarUrl(id) };
}

function store(id: string, data: Buffer, type: string, has: 'sso' | 'upload', patch: Partial<Entry> = {}) {
  const ix = readIndex();
  const prev = ix[id];
  fs.mkdirSync(AVATAR_DIR, { recursive: true, mode: 0o700 });
  const tmp = `${fileOf(id)}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data, { mode: 0o600 });
  fs.renameSync(tmp, fileOf(id));
  // The version also carries a hash of the picture, so a lost index.json never reuses an address a browser cached.
  const h = createHash('sha256').update(data).digest('hex').slice(0, 8);
  ix[id] = { ...prev, ...patch, type, has, h, v: (prev?.v ?? 0) + 1 };
  writeIndex(ix);
}

/** The person's own upload. Throws with a message for the person on a bad file. */
export function setUpload(id: string, data: Buffer) {
  if (!ID.test(id)) throw new Error('Unknown person.');
  if (data.length > MAX_BYTES) throw new Error('The picture is too big (1 MB at most).');
  const type = imageType(data);
  if (!type) throw new Error('Not a picture (PNG, JPEG, WebP or GIF).');
  store(id, data, type, 'upload', { mode: 'upload' });
}

/** Back to the sign-in picture after an upload (fetched again when it is not kept). Nothing changes when the fetch fails,
 *  so the upload stays and the person can try again. */
export async function useSsoPicture(id: string, fetcher: typeof fetch = fetch): Promise<void> {
  if (!ID.test(id)) throw new Error('Unknown person.');
  const e = readIndex()[id];
  if (!e?.sso) throw new Error('No picture of your sign-in account is known yet.');
  if (e.has === 'sso') {
    const ix = readIndex();
    ix[id] = { ...ix[id], mode: 'sso', v: ix[id].v + 1 };
    return writeIndex(ix);
  }
  const pic = await download(e.sso, fetcher);
  if (!pic) throw new Error('Could not load the picture of your sign-in account. Try again later.');
  store(id, pic.data, pic.type, 'sso', { mode: 'sso', ssoAt: Date.now() });
}

const MAX_HOPS = 3;

/** The picture at an allowed address: every redirect hop is checked before it is requested (never an address inside
 *  the network), and the body is read only up to MAX_BYTES. Null on anything else. */
export async function download(url: string, fetcher: typeof fetch = fetch): Promise<{ data: Buffer; type: string } | null> {
  let at = url;
  try {
    for (let hop = 0; hop <= MAX_HOPS; hop++) {
      if (!ssoUrlAllowed(at)) return null;
      const res = await fetcher(at, { redirect: 'manual', signal: AbortSignal.timeout(8000) });
      if (res.status >= 300 && res.status < 400) {
        const next = res.headers.get('location');
        await res.body?.cancel().catch(() => {});
        if (!next) return null;
        at = new URL(next, at).toString();
        continue;
      }
      if (!res.ok || !res.body) return null;
      if (Number(res.headers.get('content-length') ?? 0) > MAX_BYTES) {
        await res.body.cancel().catch(() => {});
        return null;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        size += chunk.length;
        if (size > MAX_BYTES) return null;
        chunks.push(Buffer.from(chunk));
      }
      const data = Buffer.concat(chunks);
      const type = imageType(data);
      return type ? { data, type } : null;
    }
  } catch {
    return null;
  }
  return null;
}

async function fetchSso(id: string, url: string, fetcher: typeof fetch): Promise<boolean> {
  const ix = readIndex();
  const e: Entry = ix[id] ?? { v: 0 };
  if (e.sso === url && (e.has === 'sso' || (e.ssoAt ?? 0) > Date.now() - RETRY_MS)) return false;
  ix[id] = { ...e, sso: url, ssoAt: Date.now() };
  writeIndex(ix);
  // An upload stays the picture: the sign-in picture is only remembered for "Use account picture".
  const keepsUpload = (x: Entry | undefined) => x?.has === 'upload' && x.mode !== 'sso';
  if (keepsUpload(e)) return false;
  const pic = await download(url, fetcher);
  // Read again: the person may have uploaded a picture while this fetch ran.
  if (!pic || keepsUpload(readIndex()[id])) return false;
  store(id, pic.data, pic.type, 'sso');
  return true;
}

/** A request of the person named their sign-in picture (the header `tailscale serve` sets): keep a copy when it is
 *  new. Returns whether a new picture was stored (then the apps should load the people again). */
export async function noteSsoPicture(id: string, url: string | null, fetcher: typeof fetch = fetch): Promise<boolean> {
  if (!url || !ID.test(id) || !ssoUrlAllowed(url)) return false;
  return fetchSso(id, url, fetcher);
}

/** GET /avatar/<id>: a person's picture for every person of the server (index.ts checks the Host and who asks). */
export function serveAvatar(res: import('node:http').ServerResponse, pathname: string) {
  const f = avatarFile(pathname.slice(AVATAR_PATH.length));
  if (!f) {
    res.writeHead(404, { 'cache-control': 'no-store' }).end();
    return;
  }
  // The address carries a version, so the apps keep it until it changes.
  res.writeHead(200, { 'content-type': f.type, 'content-length': f.data.length, 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox" });
  res.end(f.data);
}
