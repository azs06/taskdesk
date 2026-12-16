import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn as spawnChild } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { devScript, devUnit, devUrl, parseLaunch, portAnswers, readLaunch, safeRel, shq } from './devservers.ts';

test('parseLaunch reads the configurations', () => {
  const r = parseLaunch(JSON.stringify({
    version: '0.0.1',
    configurations: [
      { name: 'web', runtimeExecutable: 'npm', runtimeArgs: ['run', 'dev'], port: 5774, env: { NODE_ENV: 'development' } },
      { name: 'api', runtimeExecutable: 'python3', runtimeArgs: ['-m', 'http.server', '5775'], port: 5775, cwd: 'api', autoPort: true, url: 'https://host.example.com:5775' },
    ],
  }));
  assert.deepEqual(r.errors, []);
  assert.equal(r.configs.length, 2);
  assert.deepEqual(r.configs[0], { name: 'web', runtimeExecutable: 'npm', runtimeArgs: ['run', 'dev'], port: 5774, env: { NODE_ENV: 'development' }, autoPort: false });
  assert.equal(r.configs[1].cwd, 'api');
  assert.equal(r.configs[1].autoPort, true);
});

test('parseLaunch skips bad entries with a reason', () => {
  const r = parseLaunch(JSON.stringify({
    configurations: [
      { name: 'a' },
      { name: 'b', runtimeExecutable: 'x', port: 80 },
      { name: 'c', runtimeExecutable: 'x', cwd: '../up' },
      { name: 'd', runtimeExecutable: 'x', env: { 'BAD-KEY': '1' } },
      { name: 'e', runtimeExecutable: 'x', runtimeArgs: [1] },
      { name: 'ok', runtimeExecutable: 'x' },
      { name: 'ok', runtimeExecutable: 'y' },
    ],
  }));
  assert.deepEqual(r.configs.map((c) => c.name), ['ok']);
  assert.equal(r.errors.length, 6);
  assert.match(parseLaunch('{').errors[0], /not valid JSON/);
  assert.match(parseLaunch('{}').errors[0], /no "configurations"/);
});

test('safeRel keeps a folder inside the project', () => {
  assert.ok(safeRel('web/app'));
  assert.ok(safeRel('.'));
  for (const p of ['/etc', '~/x', '../x', 'a/../../b']) assert.equal(safeRel(p), false, p);
});

test('devScript quotes every word and sets PORT', () => {
  const [c] = parseLaunch(JSON.stringify({ configurations: [{ name: 'w', runtimeExecutable: 'npm', runtimeArgs: ['run', "it's; rm -rf /"], port: 5774, cwd: 'web dir', env: { A: '$(whoami)' } }] })).configs;
  const s = devScript(c, 5774, { expose: 'sudo expose-port <port>' });
  assert.match(s, /^cd -- 'web dir' \|\| exit 1$/m);
  assert.match(s, /^export A='\$\(whoami\)'$/m);
  assert.match(s, /^export PORT=5774$/m);
  assert.match(s, /\( sudo expose-port 5774 \) >\/dev\/null 2>&1 <\/dev\/null \|\| true/);
  assert.match(s, /^exec 'npm' 'run' 'it'\\''s; rm -rf \/'$/m);
  assert.doesNotMatch(s, /^cd -- '\//m, 'no root: no cd to it');
  const rooted = devScript(c, 5774, { expose: 'sudo expose-port <port>', root: "/srv/it's app" }).split('\n');
  assert.equal(rooted[0], `cd -- '/srv/it'\\''s app' || exit 1`, 'into the project before anything else (a login profile may have moved the shell)');
  assert.equal(rooted[2], `cd -- 'web dir' || exit 1`);
  // bash reads it back as the same words
  const out = execFileSync('/bin/bash', ['-c', `${shq('printf')} '%s\\n' ${["it's; rm -rf /", '$(x)'].map(shq).join(' ')}`]).toString();
  assert.equal(out, "it's; rm -rf /\n$(x)\n");
});

test('devScript moves the port in the arguments with autoPort', () => {
  const [c] = parseLaunch(JSON.stringify({ configurations: [{ name: 'w', runtimeExecutable: 'python3', runtimeArgs: ['-m', 'http.server', '5700'], port: 5700, autoPort: true }] })).configs;
  assert.match(devScript(c, 5701), /exec 'python3' '-m' 'http.server' '5701'$/);
  assert.doesNotMatch(devScript(c, 5701), /expose/);
});

test('devUnit is a valid, stable unit name per task and server', () => {
  const u = devUnit('task-1', 'web');
  assert.match(u, /^td-dev-[a-f0-9]{16}$/);
  assert.equal(u, devUnit('task-1', 'web'));
  assert.notEqual(u, devUnit('task-1', 'api'));
  assert.notEqual(u, devUnit('task-2', 'web'));
});

test('devUrl: the config url, else the tailnet name, else localhost', () => {
  const [c] = parseLaunch(JSON.stringify({ configurations: [{ name: 'w', runtimeExecutable: 'x', port: 5774 }] })).configs;
  assert.equal(devUrl(c, 5774, 'host.tailXXXX.ts.net'), 'https://host.tailXXXX.ts.net:5774');
  assert.equal(devUrl(c, 5774, null), 'http://localhost:5774');
  assert.equal(devUrl({ ...c, url: 'http://app.example.com:5774/x' }, 5775, null), 'http://app.example.com:5775/x');
  assert.equal(devUrl({ ...c, port: undefined }, undefined, null), null);
});

test('readLaunch prefers .taskdesk/launch.json and falls back to .claude/launch.json', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'td-launch-'));
  try {
    const task = { id: 't1', cwd: tmp, place: undefined } as Parameters<typeof readLaunch>[0];
    assert.equal(await readLaunch(task), null);
    fs.mkdirSync(path.join(tmp, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(tmp, '.claude', 'launch.json'), JSON.stringify({ configurations: [{ name: 'legacy', runtimeExecutable: 'node', port: 5780 }] }));
    const fb = await readLaunch(task);
    assert.deepEqual(fb?.configs.map((c) => c.name), ['legacy']);
    fs.mkdirSync(path.join(tmp, '.taskdesk'), { recursive: true });
    fs.writeFileSync(path.join(tmp, '.taskdesk', 'launch.json'), JSON.stringify({ configurations: [{ name: 'primary', runtimeExecutable: 'node', port: 5781 }] }));
    const prim = await readLaunch(task);
    assert.deepEqual(prim?.configs.map((c) => c.name), ['primary']);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('a detached dev-server spawn failure is reported without crashing the caller', async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'td-devservers-data-'));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'td-devservers-project-'));
  const ready = path.join(root, '.ready');
  // A login profile that changes folder, like a GitHub Codespace's (/etc/profile.d/codespaces.sh): the server must
  // still start in its project, and the trap removes the project by its path, never "$PWD".
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'td-devservers-home-'));
  const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), 'td-devservers-elsewhere-'));
  fs.writeFileSync(path.join(home, '.bash_profile'), `cd -- ${shq(elsewhere)}\n`);
  const launch = {
    configurations: [{
      name: 'web',
      runtimeExecutable: '/bin/bash',
      runtimeArgs: ['-c', `trap ${shq(`rm -rf -- ${shq(root)}; exit 0`)} TERM; : > .ready; while :; do sleep 0.05; done`],
    }],
  };
  fs.mkdirSync(path.join(root, '.claude'));
  fs.writeFileSync(path.join(root, '.claude', 'launch.json'), JSON.stringify(launch));

  const script = `
    import fs from 'node:fs';
    import { startDevServer, stopDevServer } from ${JSON.stringify(new URL('./devservers.ts', import.meta.url).href)};
    import { until } from ${JSON.stringify(new URL('./testuntil.ts', import.meta.url).href)};
    const task = { id: 'spawn-failure-test', cwd: ${JSON.stringify(root)} };
    try {
      const first = await startDevServer(task, 'web');
      if (!first.ok) throw new Error(first.error);
      await until('dev server trap ready', () => fs.existsSync(${JSON.stringify(ready)}), 5000);
      const restarted = await startDevServer(task, 'web');
      console.log(JSON.stringify({ first, restarted }));
    } finally {
      await stopDevServer(task, 'web');
      fs.rmSync(${JSON.stringify(root)}, { recursive: true, force: true });
    }
  `;
  const child = spawnChild(process.execPath, ['--input-type=module', '-e', script], {
    env: { PATH: process.env.PATH, HOME: home, TASKDESK_DATA: data },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout?.on('data', (data: Buffer) => (stdout += data.toString()));
  child.stderr?.on('data', (data: Buffer) => (stderr += data.toString()));

  try {
    const [code] = await once(child, 'close') as [number | null];
    assert.equal(code, 0, stderr);
    const result = JSON.parse(stdout.trim().split('\n').at(-1)!);
    assert.equal(result.first.ok, true);
    assert.equal(result.restarted.ok, false);
    assert.equal(result.restarted.error, 'The server could not be started.');
    assert.match(result.restarted.log, /ENOENT/);
    assert.deepEqual(fs.readdirSync(elsewhere), [], 'the folder the profile went to stays untouched');
  } finally {
    for (const d of [root, data, home, elsewhere]) fs.rmSync(d, { recursive: true, force: true });
  }
});

test('devShare: on the Taskdesk network a dev server gets one share link (the same across restarts) with its tailnet address', async () => {
  const { devShare } = await import('./devservers.ts');
  const { getShare, deleteShare, listShares } = await import('./meshshare.ts');
  const mesh = { TASKDESK_MESH_CONTROL: 'https://mesh.example.com', TASKDESK_MESH_NAME: 'taskdesk.mesh.internal' } as NodeJS.ProcessEnv;
  const task = { id: 'devshare-test', owner: undefined };
  assert.equal(devShare(task, 'web', 5199, null, { create: true, env: {} }), null, 'no Taskdesk network: no share');
  assert.equal(devShare(task, 'web', undefined, null, { create: true, env: mesh }), null, 'no port: no share');
  const a = devShare(task, 'web', 5199, 'box.tailxxxx.ts.net', { create: true, env: mesh });
  assert.match(a ?? '', /^taskdesk:\/\/netshare\/[a-f0-9]{16}$/);
  const b = devShare(task, 'web', 5199, 'box.tailxxxx.ts.net', { create: true, env: mesh });
  assert.equal(b, a, 'a restart keeps the link');
  assert.equal(devShare(task, 'web', 5199, null, { env: mesh }), a, 'the list finds it without making one');
  const id = a!.split('/').pop()!;
  assert.equal(getShare(id)?.tailnet, 'https://box.tailxxxx.ts.net:5199');
  for (const s of listShares(null, false)) if (s.task === task.id) deleteShare(s.id, null, false, true);
});

test('agent texts: the Taskdesk network gets share links, a tailnet server the tailnet', async () => {
  const { pagesByUrl, serverPagesNote } = await import('./prompts.ts');
  const mesh = { TASKDESK_MESH_CONTROL: 'https://mesh.example.com', TASKDESK_MESH_NAME: 'taskdesk.mesh.internal' } as NodeJS.ProcessEnv;
  assert.match(serverPagesNote(mesh), /share_port/);
  assert.match(serverPagesNote(mesh), /dev server API.*quota handoffs/);
  assert.match(serverPagesNote(mesh), /independently of the agent/);
  assert.doesNotMatch(serverPagesNote(mesh), /tailscale serve/);
  assert.match(pagesByUrl('Alex', mesh), /taskdesk:\/\/netshare/);
  assert.match(serverPagesNote({}), /tailscale serve/);
  assert.match(pagesByUrl('Alex', {}), /ts\.net/);
});

test('portAnswers finds a server that listens on ::1 only', async () => {
  const server = net.createServer().listen(0, '::1');
  await once(server, 'listening').catch(() => {});
  if (!server.listening) return; // this machine has no IPv6 loopback
  try {
    assert.equal(await portAnswers((server.address() as net.AddressInfo).port), true);
  } finally {
    server.close();
  }
});
