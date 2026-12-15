// The accounts lock (lib/accounts.mjs) creates CONFIG_DIR when it does not exist yet (fresh install or
// custom TASKDESK_KIT_HOME).
// Run: node --test test/accounts.test.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ckaccounts-')))
const kitHome = path.join(root, 'nested', 'kit')
const lockDir = path.join(kitHome, 'accounts.lock')
process.env.HOME = root
process.env.TASKDESK_KIT_HOME = kitHome
process.env.TASKDESK_KIT_SECRETS = 'file'
const accounts = await import('../lib/accounts.mjs')
const secrets = await import('../lib/secrets.mjs')

test('renewSaved creates missing CONFIG_DIR instead of throwing ENOENT on lock()', async () => {
  fs.rmSync(kitHome, { recursive: true, force: true })
  assert.equal(fs.existsSync(kitHome), false)

  const res = await accounts.renewSaved({
    io: {
      read: () => null,
      write: () => {},
      live: () => null,
    },
  })

  assert.deepEqual(res, [])
  assert.equal(fs.existsSync(kitHome), true)
  assert.equal(fs.existsSync(lockDir), false, 'lock is released after renewSaved')
})

test('use() creates missing CONFIG_DIR instead of throwing ENOENT on withLock()', async () => {
  fs.rmSync(kitHome, { recursive: true, force: true })
  assert.equal(fs.existsSync(kitHome), false)

  await assert.rejects(() => accounts.use('missing@example.com'), /No saved account "missing@example\.com"/)
  assert.equal(fs.existsSync(kitHome), true)
  assert.equal(fs.existsSync(lockDir), false, 'lock is released after use() throws')
})

test('a failed switch from a signed-out state deletes the login item instead of writing "null"', async () => {
  fs.mkdirSync(kitHome, { recursive: true })
  fs.writeFileSync(path.join(kitHome, 'accounts.json'), JSON.stringify({ active: null, accounts: [{ email: 'ada@example.com' }] }))
  // A fake Keychain in memory (never the real one): no live login, and the switch reads back without claudeAiOauth.
  const store = new Map([['taskdesk-accounts', JSON.stringify({ claudeAiOauth: { accessToken: 'tok', expiresAt: Date.now() + 10_000 } })]])
  const calls = []
  let justWritten = false
  secrets._setKeychain(([cmd, ...args]) => {
    const service = args[args.indexOf('-s') + 1]
    calls.push([cmd, service])
    if (cmd === 'add-generic-password') {
      store.set(service, Buffer.from(args[args.indexOf('-X') + 1], 'hex').toString('utf8'))
      justWritten = true
      return { ok: true, out: '', err: '' }
    }
    if (cmd === 'delete-generic-password') return { ok: store.delete(service), out: '', err: '' }
    const fresh = justWritten
    justWritten = false
    const val = service === 'Claude Code-credentials' && store.has(service) && !fresh ? '{}' : store.get(service)
    return val === undefined ? { ok: false, out: '', err: '' } : { ok: true, out: '', err: `password: 0x${Buffer.from(val).toString('hex')}` }
  })
  try {
    await assert.rejects(() => accounts.use('ada@example.com'), /Switch could not be verified/)
    assert.ok(calls.some(([cmd, s]) => cmd === 'delete-generic-password' && s === 'Claude Code-credentials'))
    assert.equal(store.has('Claude Code-credentials'), false)
  } finally {
    secrets._setKeychain(null)
  }
})

test.after(() => fs.rmSync(root, { recursive: true, force: true }))
