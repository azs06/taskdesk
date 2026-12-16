// Profile pictures (avatars.ts): which picture shows, uploads, the sign-in picture and its host check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const data = fs.mkdtempSync(path.join(os.tmpdir(), 'td-avatars-'));
process.env.TASKDESK_DATA = data;
const av = await import('./avatars.ts');
process.on('exit', () => fs.rmSync(data, { recursive: true, force: true }));

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24, 1)]);
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(24, 2)]);
const GOOGLE = 'https://lh3.googleusercontent.com/a/abc=s96-c';

/** A fake fetch: answers with these bytes (or a redirect per address) and counts its calls. */
function fakeFetch(body: Buffer, opts: { status?: number; redirects?: Record<string, string> } = {}) {
  const calls: string[] = [];
  const f = (async (url: string) => {
    calls.push(String(url));
    const to = opts.redirects?.[String(url)];
    if (to) return new Response(null, { status: 302, headers: { location: to } });
    return new Response(new Uint8Array(body), { status: opts.status ?? 200 });
  }) as typeof fetch;
  return { f, calls };
}

test('imageType knows PNG, JPEG, WebP and GIF, nothing else', () => {
  assert.equal(av.imageType(png), 'image/png');
  assert.equal(av.imageType(jpeg), 'image/jpeg');
  assert.equal(av.imageType(Buffer.from('RIFF\0\0\0\0WEBPVP8 ')), 'image/webp');
  assert.equal(av.imageType(Buffer.from('GIF89a......')), 'image/gif');
  assert.equal(av.imageType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), null);
  assert.equal(av.imageType(Buffer.from('short')), null);
});

test('only https pictures of the sign-in providers are fetched', () => {
  assert.ok(av.ssoUrlAllowed(GOOGLE));
  assert.ok(av.ssoUrlAllowed('https://avatars.githubusercontent.com/u/1?v=4'));
  assert.ok(!av.ssoUrlAllowed('http://lh3.googleusercontent.com/a/x'));
  assert.ok(!av.ssoUrlAllowed('https://googleusercontent.com.example.com/a'));
  assert.ok(!av.ssoUrlAllowed('https://user:pw@lh3.googleusercontent.com/a')); // private-scan: allow made-up credentials in a URL, refused by the test
  assert.ok(!av.ssoUrlAllowed('https://lh3.googleusercontent.com:8443/a'));
  assert.ok(!av.ssoUrlAllowed('https://100.64.0.1/a'));
  assert.ok(!av.ssoUrlAllowed('not a url'));
});

test('Settings names where the sign-in picture comes from', () => {
  assert.equal(av.ssoProvider(GOOGLE), 'Google');
  assert.equal(av.ssoProvider('https://avatars.githubusercontent.com/u/1?v=4'), 'GitHub');
  assert.equal(av.ssoProvider('https://evil.example.com/a.png'), undefined);
  assert.equal(av.ssoProvider(undefined), undefined);
});

test('nobody has a picture at first: the initials', () => {
  assert.equal(av.avatarUrl('ana'), undefined);
  assert.deepEqual(av.avatarState('ana'), { mode: 'initials', sso: false, url: undefined });
  assert.deepEqual(av.withAvatars([{ id: 'ana', name: 'Ana' }]), [{ id: 'ana', name: 'Ana' }]);
});

test('the sign-in picture is kept once, then shown', async () => {
  const { f, calls } = fakeFetch(jpeg);
  assert.equal(await av.noteSsoPicture('ana', GOOGLE, f), true);
  assert.equal(await av.noteSsoPicture('ana', GOOGLE, f), false, 'the same address is not fetched again');
  assert.equal(calls.length, 1);
  const url = av.avatarUrl('ana')!;
  assert.match(url, /^\/avatar\/ana\?v=\d+-[0-9a-f]{8}$/);
  assert.deepEqual(av.avatarFile('ana'), { type: 'image/jpeg', data: jpeg });
  assert.equal(av.avatarState('ana').mode, 'sso');
  assert.equal(av.avatarState('ana').from, 'Google');
  assert.equal(av.withAvatars([{ id: 'ana' }])[0].avatar, url);
});

test('a picture from elsewhere, a redirect away or no image is not kept', async () => {
  assert.equal(await av.noteSsoPicture('bo', 'https://evil.example.com/a.png', fakeFetch(png).f), false);
  const away = fakeFetch(png, { redirects: { [GOOGLE]: 'http://100.64.0.1/internal' } });
  assert.equal(await av.noteSsoPicture('bo', GOOGLE, away.f), false);
  assert.deepEqual(away.calls, [GOOGLE], 'a redirect to an address inside the network is never requested');
  assert.equal(await av.noteSsoPicture('cy', GOOGLE, fakeFetch(Buffer.from('<html>not a picture</html>')).f), false);
  assert.equal(await av.noteSsoPicture('dee', GOOGLE, fakeFetch(png, { status: 404 }).f), false);
  for (const id of ['bo', 'cy', 'dee']) assert.equal(av.avatarUrl(id), undefined);
});

test('an upload wins over the sign-in picture and stays when a new one comes', async () => {
  const before = av.avatarUrl('ana');
  av.setUpload('ana', png);
  assert.notEqual(av.avatarUrl('ana'), before, 'a new version, so the apps load it again');
  assert.equal(av.avatarFile('ana')!.type, 'image/png');
  assert.equal(await av.noteSsoPicture('ana', `${GOOGLE}2`, fakeFetch(jpeg).f), false);
  assert.equal(av.avatarFile('ana')!.type, 'image/png');
  assert.deepEqual({ ...av.avatarState('ana'), url: undefined }, { mode: 'upload', sso: true, from: 'Google', url: undefined });
});

test('uploads must be small pictures', () => {
  assert.throws(() => av.setUpload('ana', Buffer.from('<svg onload=alert(1)>............')), /Not a picture/);
  assert.throws(() => av.setUpload('ana', Buffer.concat([png, Buffer.alloc(av.MAX_BYTES)])), /too big/);
  assert.throws(() => av.setUpload('../x', png), /Unknown person/);
});

test('the account picture comes back after an upload on request', async () => {
  const { f } = fakeFetch(jpeg);
  await av.useSsoPicture('ana', f);
  assert.equal(av.avatarState('ana').mode, 'sso');
  assert.equal(av.avatarFile('ana')!.type, 'image/jpeg');
  await assert.rejects(av.useSsoPicture('nobody'), /No picture of your sign-in account/);
});

test('a redirect between allowed hosts is followed', async () => {
  const other = 'https://lh4.googleusercontent.com/b';
  const { f, calls } = fakeFetch(png, { redirects: { [GOOGLE + 'r']: other } });
  assert.equal(await av.noteSsoPicture('eve', GOOGLE + 'r', f), true);
  assert.deepEqual(calls, [GOOGLE + 'r', other]);
});

test('a picture bigger than the limit is not read to the end', async () => {
  assert.equal(await av.download(GOOGLE, fakeFetch(Buffer.concat([png, Buffer.alloc(av.MAX_BYTES)])).f), null);
});

test('an upload made while the sign-in picture loads is kept', async () => {
  let release!: () => void;
  const slow = (async () => {
    await new Promise<void>((r) => (release = r));
    return new Response(new Uint8Array(jpeg));
  }) as typeof fetch;
  const pending = av.noteSsoPicture('fay', GOOGLE, slow);
  av.setUpload('fay', png);
  release();
  assert.equal(await pending, false);
  assert.equal(av.avatarFile('fay')!.type, 'image/png');
});

test('a failed switch back to the account picture keeps the upload', async () => {
  av.setUpload('gus', png);
  await av.noteSsoPicture('gus', GOOGLE, fakeFetch(jpeg).f);
  await assert.rejects(av.useSsoPicture('gus', fakeFetch(jpeg, { status: 500 }).f), /Could not load/);
  assert.equal(av.avatarState('gus').mode, 'upload');
  assert.equal(av.avatarFile('gus')!.type, 'image/png');
});
