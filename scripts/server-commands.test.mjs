// The optional server scripts copy commands into /usr/local (taskdesk-reboot-if-needed, taskdesk-join, …). An update
// does not run them again; install-server.sh runs refresh-commands.sh, which brings the copies that are there up to date.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./server/refresh-commands.sh', import.meta.url));
const server = (f) => fs.readFileSync(fileURLToPath(new URL(`./server/${f}`, import.meta.url)), 'utf8');

test('an update brings the installed server commands to the new version, and installs none', () => {
  const prefix = fs.mkdtempSync(path.join(os.tmpdir(), 'td-commands-'));
  try {
    const sbin = path.join(prefix, 'usr/local/sbin');
    fs.mkdirSync(sbin, { recursive: true });
    const reboot = path.join(sbin, 'taskdesk-reboot-if-needed');
    fs.writeFileSync(reboot, '#!/bin/sh\n# the copy of an older version\n', { mode: 0o750 });
    const run = () => execFileSync('bash', [script], { env: { PATH: process.env.PATH, TASKDESK_COMMANDS_ROOT: prefix }, encoding: 'utf8' });

    assert.match(run(), /taskdesk-reboot-if-needed updated/);
    assert.equal(fs.readFileSync(reboot, 'utf8'), server('reboot-if-needed.sh'));
    assert.deepEqual(fs.readdirSync(sbin), ['taskdesk-reboot-if-needed']);
    assert.equal(run().trim(), '', 'up to date: nothing to say');
  } finally {
    fs.rmSync(prefix, { recursive: true, force: true });
  }
});
