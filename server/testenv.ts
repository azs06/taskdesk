// Loaded before every test file (`pnpm test` runs `node --import ./server/testenv.ts --test …`; one file by hand:
// `node --import ./server/testenv.ts --test server/x.test.ts`). Without TASKDESK_DATA, server/store.ts and the
// modules like it use ~/.taskdesk, the data folder of the Taskdesk running on this computer: an import alone made
// events/ there, and a test could write the person's real files (mesh-shares.json, #2613). Each test file gets a
// fresh folder under the tmp folder instead; a test that sets its own TASKDESK_DATA first keeps it.
// Imports nothing of Taskdesk: it must run before any module reads the variable.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

if (!process.env.TASKDESK_DATA) process.env.TASKDESK_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'td-test-data-'));
// Codex turns run on the app-server by default (server/codexturn.ts). The tests' fake Codex CLIs speak exec's JSONL only,
// so they keep the SDK's exec; codexturn.test.ts tests the app-server with a fake of its own.
process.env.TASKDESK_CODEX_TRANSPORT ??= 'sdk';
