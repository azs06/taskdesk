import { bridgeErrorText, hostOf, parseCode, shouldRetry } from './shared.js'

const $ = (id) => document.getElementById(id)

async function render() {
  const s = await chrome.runtime.sendMessage({ type: 'status' }).catch(() => null)
  const configured = !!s?.configured
  $('off').hidden = configured
  $('on').hidden = !configured
  if (!configured) return
  const host = hostOf(s.server)
  $('onDot').className = s.connected ? 'dot' : 'dot off'
  $('onText').textContent = ''
  $('onText').append(s.connected ? 'Connected to ' : shouldRetry(s.error) ? 'Connecting to ' : 'Disconnected from ', Object.assign(document.createElement('b'), { textContent: host }))
  // Another Chrome took over: this one stays off (no ping-pong, #5426) until the person takes it back here.
  $('reconnect').hidden = s.connected || s.error !== 'replaced'
  const n = s.claims.length
  $('counts').textContent = s.connected ? `${s.tabs} tab${s.tabs === 1 ? '' : 's'} visible · ${n} in use by an agent` : (s.error && shouldRetry(s.error) ? `${bridgeErrorText(s.error, s.server)} It tries again by itself.` : bridgeErrorText(s.error, s.server)) || (s.connecting ? 'Waiting for Dreamshift to accept this Chrome…' : 'Dreamshift is not reachable right now. It tries again by itself.')
  const list = $('claims')
  list.textContent = ''
  for (const c of s.claims) {
    const row = document.createElement('div')
    row.className = 'claim'
    let site = ''
    try { site = new URL(c.url).host } catch {}
    row.append(Object.assign(document.createElement('span'), { textContent: c.label }), Object.assign(document.createElement('span'), { className: 'tag', textContent: site || 'tab' }))
    list.append(row)
  }
}

$('connect').addEventListener('click', async () => {
  const parsed = parseCode($('code').value)
  $('codeErr').hidden = !!parsed
  if (!parsed) return
  // The same confirm page as Dreamshift's Connect button: the person allows it there.
  await chrome.tabs.create({ url: chrome.runtime.getURL(`connect.html#s=${encodeURIComponent(parsed.server)}&c=${parsed.code}`) })
  window.close()
})
$('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('connect').click() })
$('reconnect').addEventListener('click', async () => {
  $('reconnect').disabled = true
  await chrome.runtime.sendMessage({ type: 'reconnect' }).catch(() => null)
  $('reconnect').disabled = false
  await render()
})
$('disconnect').addEventListener('click', async () => {
  await chrome.storage.local.set({ off: true })
  await chrome.storage.local.remove(['server', 'token'])
  await chrome.runtime.sendMessage({ type: 'reconnect' }).catch(() => null)
  await render()
})

render()
setInterval(render, 2000)
