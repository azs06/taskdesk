// install-agy.sh against stubbed uname/curl/sha512sum/install: the URL and sum per architecture, the no-op when the
// pinned version is there, and nothing installed on a bad sum or an unknown architecture.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./install-agy.sh', import.meta.url));
const SRC = fs.readFileSync(SCRIPT, 'utf8');
const [VERSION, BUILD] = ['AGY_VERSION', 'AGY_BUILD'].map((k) => SRC.match(new RegExp(`^${k}=(\\S+)`, 'm'))[1]);
const URL_BASE = `https://storage.googleapis.com/antigravity-public/antigravity-cli/${VERSION}-${BUILD}`;

function run(arch, { have, sumOk = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-install-agy-'));
  const stub = (name, body) => fs.writeFileSync(path.join(dir, name), `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  const read = (f) => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8').trim() : '');
  try {
    stub('antigravity', `echo ${VERSION}`);
    spawnSync('tar', ['-czf', path.join(dir, 'fixture.tgz'), '-C', dir, 'antigravity']);
    if (have) stub('agy', `echo ${have}`);
    stub('uname', `echo ${arch}`);
    stub('curl', `echo "\${@: -3:1}" > ${dir}/url; cp ${dir}/fixture.tgz "\${@: -1}"`);
    stub('sha512sum', `cat > ${dir}/sum; exit ${sumOk ? 0 : 1}`);
    stub('install', `echo "$*" > ${dir}/installed; cp "\${@: -2:1}" "\${@: -1}"`);
    const env = { PATH: `${dir}:${process.env.PATH}`, AGY_DEST: path.join(dir, 'agy') };
    const r = spawnSync('bash', [SCRIPT], { env, encoding: 'utf8' });
    return { ...r, url: read('url'), sum: read('sum').split(' ')[0], installed: read('installed') };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('each architecture downloads its own file, checks its own sum and installs root-owned', () => {
  const x64 = run('x86_64');
  assert.equal(x64.status, 0, x64.stderr);
  assert.equal(x64.url, `${URL_BASE}/linux-x64/cli_linux_x64.tar.gz`);
  assert.match(x64.installed, /^-m 0755 -o root -g root /);
  assert.match(x64.stdout, new RegExp(`Antigravity CLI ${VERSION} installed`));
  for (const arch of ['aarch64', 'arm64']) {
    const arm = run(arch);
    assert.equal(arm.status, 0, arm.stderr);
    assert.equal(arm.url, `${URL_BASE}/linux-arm/cli_linux_arm64.tar.gz`);
    assert.match(arm.sum, /^[0-9a-f]{128}$/);
    assert.notEqual(arm.sum, x64.sum);
  }
});

test('the pinned version already there is a no-op', () => {
  const r = run('aarch64', { have: VERSION });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual([r.url, r.installed, r.stdout.trim()], ['', '', `Antigravity CLI ${VERSION}`]);
});

test('a bad sum or an unknown architecture installs nothing', () => {
  const bad = run('x86_64', { sumOk: false });
  assert.notEqual(bad.status, 0);
  assert.equal(bad.installed, '');
  const riscv = run('riscv64');
  assert.notEqual(riscv.status, 0);
  assert.equal(riscv.url, '');
  assert.match(riscv.stderr, /No pinned Antigravity CLI for riscv64/);
});
