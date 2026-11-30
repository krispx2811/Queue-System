// Starts the real server and attacks it the way an outsider would.
import { test, before, after, describe } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { request } from 'node:http'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { io } from 'socket.io-client'
import WebSocket from 'ws'

const PORT = 3977
const BASE = `http://localhost:${PORT}`
const JSONH = { 'content-type': 'application/json' }
const PASSWORDS = { admin: 'admin-test-password', operator: 'operator-test-password', screen: 'screen-test-password', kiosk: 'kiosk-test-password' }
const dir = mkdtempSync(join(tmpdir(), 'queue-test-'))
const sleep = ms => new Promise(r => setTimeout(r, ms))

let child
let output = ''
const open = new Set()

const ENV = {
  NODE_ENV: 'production', PORT: String(PORT), DATA_FILE: join(dir, 'data.json'),
  ADMIN_PASSWORD: PASSWORDS.admin, OPERATOR_PASSWORD: PASSWORDS.operator, SCREEN_PASSWORD: PASSWORDS.screen, KIOSK_PASSWORD: PASSWORDS.kiosk,
  SESSION_SECRET: 'x'.repeat(40), SUPABASE_URL: '', SUPABASE_SERVICE_KEY: '', GEMINI_API_KEY: 'test-key-not-real', TTS_DAILY_REQUEST_LIMIT: '0',
  CLIENT_IP_HEADER: 'x-test-ip', RENDER: '', RENDER_EXTERNAL_URL: '', LICENSE_PUBLIC_KEY: '',
}

function launch(extra = {}) {
  output = ''
  const p = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, ...ENV, ...extra } })
  p.stdout.on('data', d => { output += d })
  p.stderr.on('data', d => { output += d })
  return p
}
async function start() {
  child = launch()
  for (let i = 0; i < 80; i++) {
    try { await fetch(BASE + '/api/status'); return } catch { await sleep(100) }
    if (child.exitCode !== null) throw new Error(output)
  }
  throw new Error('server did not start: ' + output)
}
const stop = () => new Promise(r => { child.once('exit', r); child.kill('SIGKILL') })
const alive = () => child.exitCode === null

let ipSeq = 0
const freshIp = () => `198.51.${100 + (++ipSeq >> 8)}.${ipSeq & 255}`

async function login(role, ip = freshIp()) {
  const res = await fetch(BASE + '/api/login', { method: 'POST', headers: { ...JSONH, 'x-test-ip': ip }, body: JSON.stringify({ password: PASSWORDS[role] }) })
  assert.equal(res.status, 200)
  return res.headers.getSetCookie()[0].split(';')[0]
}
function connect({ cookie, origin, ip = freshIp() } = {}) {
  return new Promise((resolve, reject) => {
    const extraHeaders = { 'x-test-ip': ip, ...(cookie ? { cookie } : {}), ...(origin ? { origin } : {}) }
    const s = io(BASE, { transports: ['websocket'], forceNew: true, reconnection: false, extraHeaders })
    open.add(s)
    s.on('state:sync', st => { s.state = st; resolve(s) })
    s.on('connect_error', reject)
  })
}
const call = (s, event, data = {}) => new Promise(r => {
  const t = setTimeout(() => r('TIMEOUT'), 3000)
  s.emit(event, data, x => { clearTimeout(t); r(x) })
})
const as = async role => connect({ cookie: await login(role) })
const get = (path, cookie) => fetch(BASE + path, { headers: cookie ? { cookie } : {} })
const post = (path, body, { cookie, ip = freshIp(), origin } = {}) => fetch(BASE + path, {
  method: 'POST', headers: { ...JSONH, 'x-test-ip': ip, ...(cookie ? { cookie } : {}), ...(origin ? { origin } : {}) }, body: JSON.stringify(body),
})

before(start)
after(async () => {
  for (const s of open) s.disconnect()
  await stop()
  rmSync(dir, { recursive: true, force: true })
})

describe('anonymous visitors', () => {
  test('receive no tickets, names, operators, logs or keys', async () => {
    const admin = await as('admin')
    const t = await call(admin, 'ticket:take', { categoryId: 'surgery' })
    await call(admin, 'ticket:note', { ticketNumber: t.number, note: 'Secret Patient' })
    await call(admin, 'counter:register', { counterId: 1, operatorName: 'Nurse Secret' })
    const anon = await connect()
    const text = JSON.stringify(anon.state)
    assert.doesNotMatch(text, /Secret|test-key|ApiKey|auditLog|webhooks/)
    assert.deepEqual(anon.state.tickets, [])
    assert.equal(anon.state.counts.waiting, 1)
  })

  test('cannot read protected API routes', async () => {
    for (const p of ['/api/tickets', '/api/audit', '/api/analytics']) assert.equal((await get(p)).status, 401, p)
    assert.equal((await post('/api/tts', { texts: ['hi'], lang: 'en' })).status, 401)
    assert.equal((await get('/api/ticket/1')).status, 404)
    assert.doesNotMatch(await (await get('/api/status')).text(), /Secret/)
  })

  test('are refused every staff and admin event', async () => {
    const anon = await connect()
    const events = {
      'ticket:call': { counterId: 1 }, 'ticket:recall': { counterId: 1 }, 'ticket:skip': { counterId: 1 }, 'ticket:complete': { counterId: 1 },
      'ticket:advance': { counterId: 1 }, 'ticket:hold': { counterId: 1 }, 'ticket:unhold': { counterId: 1, ticketNumber: 1 },
      'ticket:restore': { ticketNumber: 1 }, 'ticket:transfer': { ticketNumber: 1 }, 'ticket:transferToRoom': { ticketNumber: 1, toCounterId: 2 },
      'ticket:note': { ticketNumber: 1, note: 'x' }, 'counter:register': { counterId: 1, operatorName: 'x' }, 'counter:toggle': { counterId: 1 },
      'counter:leave': { counterId: 1 }, 'counter:update': { counterId: 1, name: 'x' }, 'counter:add': {}, 'counter:delete': { counterId: 1 },
      'admin:reset': {}, 'admin:announcement': { text: 'x', action: 'add' }, 'admin:analytics': {}, 'admin:advancedAnalytics': {},
      'admin:monthlyAnalytics': {}, 'admin:export': {}, 'admin:auditLog': {}, 'admin:shifts': {}, 'settings:update': { theme: 'dark' },
      'category:add': { name: 'x', color: '#fff' }, 'category:update': { id: 'surgery', name: 'x' }, 'category:remove': { id: 'surgery' },
      'branch:add': { name: 'x' }, 'branch:switch': { branchId: 'main' }, 'branch:remove': { branchId: 'main' },
      'webhook:add': { url: 'https://example.com' }, 'webhook:remove': { id: 'x' }, 'webhook:list': {}, 'license:deactivate': {},
    }
    for (const [e, d] of Object.entries(events)) assert.deepEqual(await call(anon, e, d), { error: 'Not allowed. Please sign in.' }, e)
  })

  test('are not sent patient announcements', async () => {
    const anon = await connect()
    const staff = await as('operator')
    let heardByAnon = false
    let heardByStaff = false
    anon.on('ticket:announced', () => { heardByAnon = true })
    staff.on('ticket:announced', () => { heardByStaff = true })
    await call(staff, 'ticket:call', { counterId: 1 })
    await sleep(200)
    assert.equal(heardByStaff, true)
    assert.equal(heardByAnon, false)
    await call(staff, 'ticket:complete', { counterId: 1 })
  })
})

describe('roles', () => {
  test('a screen can watch but not act', async () => {
    const s = await as('screen')
    assert.ok(s.state.tickets.length >= 1)
    assert.equal(s.state.auditLog, undefined)
    assert.match((await call(s, 'ticket:call', { counterId: 1 })).error, /Not allowed/)
  })

  test('a kiosk can take tickets but sees no names and no display', async () => {
    const s = await as('kiosk')
    assert.deepEqual(s.state.tickets, [])
    assert.doesNotMatch(JSON.stringify(s.state), /Secret/)
    assert.ok((await call(s, 'ticket:take', { categoryId: 'surgery' })).trackCode)
    assert.match((await call(s, 'ticket:call', { counterId: 1 })).error, /Not allowed/)
    const cookie = await login('kiosk')
    assert.equal((await post('/api/tts', { texts: ['hi'], lang: 'en' }, { cookie })).status, 403)
    assert.equal((await get('/api/tickets', cookie)).status, 403)
  })

  test('an operator cannot do admin work', async () => {
    const s = await as('operator')
    assert.equal(s.state.auditLog, undefined)
    for (const [e, d] of [['admin:reset', {}], ['settings:update', { theme: 'dark' }], ['counter:update', { counterId: 1, name: 'x' }], ['webhook:list', {}]]) {
      assert.match((await call(s, e, d)).error, /Not allowed/, e)
    }
    const cookie = await login('operator')
    assert.equal((await get('/api/audit', cookie)).status, 403)
    assert.equal((await get('/api/tickets', cookie)).status, 200)
  })

  test('nobody, not even admin, is sent the voice key', async () => {
    for (const role of ['kiosk', 'screen', 'operator', 'admin']) {
      const s = await as(role)
      assert.doesNotMatch(JSON.stringify(s.state), /test-key-not-real/, role)
    }
    const s = await as('admin')
    assert.equal(s.state.settings.hasNaturalVoice, true)
    assert.ok((await call(s, 'settings:update', { elevenLabsApiKey: 'sk_x' })).error) // no longer exists
  })
})

describe('sessions', () => {
  test('cookie is HttpOnly and SameSite=Strict, and Secure over https', async () => {
    const res = await fetch(BASE + '/api/login', { method: 'POST', headers: { ...JSONH, 'x-test-ip': freshIp(), 'x-forwarded-proto': 'https' }, body: JSON.stringify({ password: PASSWORDS.admin }) })
    for (const c of res.headers.getSetCookie()) assert.match(c, /HttpOnly; SameSite=Strict.*Secure/)
  })

  test('screens do not expire and can renew; staff sessions do expire', async () => {
    const read = c => JSON.parse(Buffer.from(c.split('=')[1].split('.')[0], 'base64url'))
    const screen = await login('screen')
    assert.equal(read(screen).exp, 0)
    const hours = (read(await login('admin')).exp - Date.now()) / 3600_000
    assert.ok(hours > 11 && hours < 12.01) // allow for clock rounding
    const renewed = await post('/api/session/renew', {}, { cookie: screen })
    assert.match(renewed.headers.get('set-cookie'), /Max-Age=34560000/)
    assert.equal((await post('/api/session/renew', {}, { cookie: await login('operator') })).headers.get('set-cookie'), null)
    assert.equal((await post('/api/session/renew', {})).status, 401)
  })

  test('forged, altered and unsigned cookies are ignored', async () => {
    const real = await login('operator')
    const [name, token] = real.split('=')
    const [body, sig] = token.split('.')
    const admin = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url')), role: 'admin' })).toString('base64url')
    for (const bad of [`${name}=${admin}.${sig}`, `${name}=${body}.`, `${name}=${body}`, `${name}=x.y`, `${name}=${body}.AAAA`]) {
      assert.equal((await get('/api/tickets', bad)).status, 401, bad)
    }
  })

  test('logout kills the session and its live sockets', async () => {
    const cookie = await login('admin')
    const s = await connect({ cookie })
    const closed = new Promise(r => s.on('disconnect', r))
    await post('/api/logout', {}, { cookie })
    await closed
    assert.equal((await get('/api/tickets', cookie)).status, 401)
  })

  test('password guessing is blocked after 10 tries, for that address only', async () => {
    const ip = freshIp()
    for (let i = 0; i < 10; i++) assert.equal((await post('/api/login', { password: 'guess' + i }, { ip })).status, 401)
    assert.equal((await post('/api/login', { password: PASSWORDS.admin }, { ip })).status, 429)
    await login('admin')
  })

  test('parallel guesses cannot beat the limit, and only a few run at once', async () => {
    const ip = freshIp()
    const all = await Promise.all(Array.from({ length: 30 }, (_, i) => post('/api/login', { password: 'p' + i }, { ip })))
    assert.ok(all.filter(r => r.status === 401).length <= 10)
    assert.ok(all.some(r => r.status === 503))
  })

  test('a stranger on the same wifi cannot lock out a browser that signed in before', async () => {
    const ip = freshIp()
    const first = await post('/api/login', { password: PASSWORDS.operator }, { ip })
    const device = first.headers.getSetCookie().find(c => c.startsWith('queue_device=')).split(';')[0]
    for (let i = 0; i < 10; i++) await post('/api/login', { password: 'bad' + i }, { ip })
    assert.equal((await post('/api/login', { password: PASSWORDS.operator }, { ip })).status, 429)
    assert.equal((await post('/api/login', { password: PASSWORDS.operator }, { ip, cookie: device })).status, 200)
    assert.equal((await post('/api/login', { password: PASSWORDS.operator }, { ip, cookie: 'queue_device=fake.AAAA' })).status, 429)
    // The known browser is limited too.
    for (let i = 0; i < 10; i++) await post('/api/login', { password: 'bad' + i }, { ip, cookie: device })
    assert.equal((await post('/api/login', { password: PASSWORDS.operator }, { ip, cookie: device })).status, 429)
  })

  test('knowing one password does not give unlimited guesses at another', async () => {
    const ip = freshIp()
    for (let i = 0; i < 9; i++) await post('/api/login', { password: 'bad' + i }, { ip })
    assert.equal((await post('/api/login', { password: PASSWORDS.screen }, { ip })).status, 200)
    await post('/api/login', { password: 'bad' }, { ip })
    assert.equal((await post('/api/login', { password: PASSWORDS.screen }, { ip })).status, 429)
  })

  test('IPv6 neighbours share one limit', async () => {
    for (let i = 0; i < 10; i++) await post('/api/login', { password: 'bad' + i }, { ip: `2001:db8:1:2::${i + 1}` })
    assert.equal((await post('/api/login', { password: PASSWORDS.admin }, { ip: '2001:db8:1:2:ffff::9' })).status, 429)
    assert.equal((await post('/api/login', { password: PASSWORDS.admin }, { ip: '2001:db8:1:3::1' })).status, 200)
  })

  test('signing a screen in again keeps its session', async () => {
    const cookie = await login('screen')
    const again = await post('/api/login', { password: PASSWORDS.screen }, { cookie })
    assert.equal(again.headers.getSetCookie()[0].split(';')[0], cookie)
  })
})

describe('other websites', () => {
  test('cannot open a socket', async () => {
    await assert.rejects(connect({ origin: 'https://evil.example' }))
    await connect({ origin: BASE })
  })
  test('cannot call the API and get no CORS headers', async () => {
    const res = await post('/api/ticket', { categoryId: 'surgery' }, { origin: 'https://evil.example' })
    assert.equal(res.status, 403)
    assert.equal(res.headers.get('access-control-allow-origin'), null)
  })
})

describe('tickets', () => {
  test('tracking works only with the code and shows no name', async () => {
    const anon = await connect()
    const t = await call(anon, 'ticket:take', { categoryId: 'new-visit' })
    assert.match(t.trackCode, /^[A-Z2-9]{8}$/)
    const found = await call(anon, 'track:lookup', { code: `${t.trackCode.slice(0, 4).toLowerCase()}-${t.trackCode.slice(4)}` })
    assert.equal(found.ticket.number, t.number)
    assert.equal('notes' in found.ticket, false)
    assert.equal((await get('/api/ticket/' + t.trackCode)).status, 200)
    for (const code of ['1', String(t.number), '', 'AAAAAAAA']) assert.equal(await call(anon, 'track:lookup', { code }), null)
  })

  test('spam is limited and unknown categories are refused', async () => {
    const ip = freshIp()
    assert.equal((await post('/api/ticket', { categoryId: 'bogus' }, { ip })).status, 400)
    let made = 0
    for (let i = 0; i < 40; i++) if ((await post('/api/ticket', { categoryId: 'follow-up' }, { ip })).status === 200) made++
    assert.equal(made, 30)
    const s = await connect({ ip }) // the socket shares the same limit
    assert.equal((await call(s, 'ticket:take', { categoryId: 'follow-up' })).error, 'rate limited')
  })
})

describe('outages caused by strangers', () => {
  test('the queue filling up with fake tickets does not stop a signed-in kiosk', async () => {
    const ip = freshIp()
    const cookie = await login('kiosk')
    for (let i = 0; i < 31; i++) await post('/api/ticket', { categoryId: 'follow-up' }, { ip })
    for (let n = 0; n < 4; n++) { const other = freshIp(); for (let i = 0; i < 31; i++) await post('/api/ticket', { categoryId: 'follow-up' }, { ip: other }) }
    assert.equal((await post('/api/ticket', { categoryId: 'follow-up' }, { ip: freshIp() })).status, 429)
    assert.equal((await post('/api/ticket', { categoryId: 'follow-up' }, { ip, cookie })).status, 200)
  })

  test('holding connections open cannot get around the limit or block staff', async () => {
    const ip = freshIp()
    const held = []
    let refused = 0
    const openRaw = () => new Promise(r => {
      const ws = new WebSocket(`ws://localhost:${PORT}/socket.io/?EIO=4&transport=websocket`, { headers: { 'x-test-ip': ip } })
      held.push(ws)
      ws.on('open', () => r(ws))
      ws.on('error', () => { refused++; r(null) })
    })
    for (let i = 0; i < 12; i++) await Promise.all(Array.from({ length: 20 }, openRaw))
    assert.equal(refused, 40) // 240 tries, 200 allowed
    // Leaving the namespace closes the connection instead of hiding it.
    const ws = held[0]
    const closed = new Promise(r => ws.on('close', r))
    ws.send('40')
    await sleep(150)
    ws.send('41')
    await closed
    await connect({ ip, cookie: await login('operator', freshIp()) }) // same address, signed in
    for (const w of held) w.terminate()
  })

  test('asking for wait times over and over stays fast', async () => {
    const socks = await Promise.all(Array.from({ length: 50 }, () => connect()))
    for (const s of socks) for (let i = 0; i < 59; i++) s.emit('kiosk:categoryWaits', {})
    const t = Date.now()
    await get('/api/status')
    assert.ok(Date.now() - t < 1000, `took ${Date.now() - t} ms`)
    socks.forEach(s => s.disconnect())
  })
})

describe('voice', () => {
  test('long text is refused before it costs anything', async () => {
    const cookie = await login('screen')
    assert.equal((await post('/api/tts', { texts: ['x'.repeat(5000)], lang: 'en' }, { cookie })).status, 400)
    assert.equal((await post('/api/tts', { texts: [{ a: 1 }], lang: 'en' }, { cookie })).status, 400)
    assert.equal((await post('/api/tts', { texts: ['hi'], lang: 'xx' }, { cookie })).status, 400)
  })
})

describe('bad input', () => {
  const junk = [undefined, null, 0, 'x', [], {}, { counterId: null }, { counterId: '1' }, { counterId: {} }, { categoryId: [] },
    { id: 5, name: 5 }, { text: null, action: 'add' }, { ticketNumber: -1 }, { __proto__: null, constructor: 1 }, { code: {} }, { key: {} }]
  const events = ['ticket:take', 'ticket:call', 'ticket:recall', 'ticket:skip', 'ticket:complete', 'ticket:advance', 'ticket:hold', 'ticket:unhold',
    'ticket:restore', 'ticket:transfer', 'ticket:transferToRoom', 'ticket:note', 'track:lookup', 'counter:register', 'counter:update', 'counter:toggle',
    'counter:leave', 'counter:delete', 'admin:announcement', 'settings:update', 'category:add', 'category:update', 'category:remove',
    'branch:add', 'branch:switch', 'branch:remove', 'webhook:add', 'webhook:remove', 'license:activate']

  test('never crashes the server, even from an admin', async () => {
    const cookie = await login('admin')
    for (const e of events) {
      const s = await connect({ cookie }) // fresh socket: fresh rate budget
      for (const j of junk) {
        s.emit(e, j)
        s.emit(e, j, 'not-a-function')
        await call(s, e, j)
      }
      s.emit(e)
      s.disconnect()
      assert.ok(alive(), `${e} crashed the server: ${output.slice(-500)}`)
    }
    assert.doesNotMatch(output, /Error in /, 'every bad message should be rejected cleanly')
  })

  test('half an emoji is repaired, not stored', async () => {
    const s = await as('operator')
    const t = await call(s, 'ticket:take', { categoryId: 'surgery' })
    await call(s, 'ticket:note', { ticketNumber: t.number, note: 'Ali \ud83d' })
    await sleep(100)
    assert.equal(s.state.tickets.find(x => x.number === t.number).notes, 'Ali \ufffd')
  })

  test('is rejected for settings', async () => {
    const s = await as('admin')
    for (const bad of [{ nope: 1 }, { theme: 'x' }, { volume: 9 }, { languages: 'en' }, { logoUrl: 'javascript:alert(1)' }, { mediaSlides: [1] },
      { customCSS: 'x'.repeat(30000) }, { voiceName: '../../x' }]) {
      assert.ok((await call(s, 'settings:update', bad)).error, JSON.stringify(bad))
    }
  })

  test('malformed and oversized HTTP bodies give a clean error', async () => {
    for (const body of ['{bad', '"x"', 'null', '[]', JSON.stringify({ categoryId: 'x'.repeat(50000) })]) {
      const res = await fetch(BASE + '/api/ticket', { method: 'POST', headers: { ...JSONH, 'x-test-ip': freshIp() }, body })
      assert.ok(res.status >= 400 && res.status < 500, body.slice(0, 20) + res.status)
      assert.doesNotMatch(await res.text(), /node_modules|at .*\.js/)
    }
    assert.equal((await fetch(BASE + '/api/login', { method: 'POST' })).status, 400)
  })

  test('event floods are throttled', async () => {
    const s = await connect()
    const all = await Promise.all(Array.from({ length: 200 }, () => call(s, 'kiosk:categoryWaits')))
    assert.ok(all.filter(r => r?.error).length >= 130)
  })
})

describe('webhooks', () => {
  test('internal addresses are refused, public https accepted', async () => {
    const s = await as('admin')
    for (const url of ['https://[::1]/', 'https://[::ffff:127.0.0.1]/', 'https://localhost./', 'https://127.0.0.1/', 'https://2130706433/', 'https://10.0.0.1/',
      'https://169.254.169.254/', 'https://[fd00::1]/', 'https://[64:ff9b::7f00:1]/', 'https://[2002:7f00:1::]/', 'https://intranet/', 'https://x.internal/',
      'https://user:pw@example.com/', 'http://example.com/', 'ftp://example.com/', 'file:///etc/passwd', 'x']) {
      assert.ok((await call(s, 'webhook:add', { url })).error, url)
    }
    for (const url of ['https://fda.gov/hook', 'https://example.com:8443/x']) {
      const w = await call(s, 'webhook:add', { url })
      assert.ok(w.id, url)
      await call(s, 'webhook:remove', { id: w.id })
    }
  })
})

describe('http hardening', () => {
  test('security headers are present', async () => {
    const h = (await fetch(BASE + '/api/status')).headers
    assert.match(h.get('content-security-policy'), /script-src 'self';/)
    assert.equal(h.get('x-frame-options'), 'DENY')
    assert.equal(h.get('x-content-type-options'), 'nosniff')
    assert.equal(h.get('referrer-policy'), 'no-referrer')
    assert.equal(h.get('x-powered-by'), null)
  })

  test('path traversal fails', async () => {
    for (const path of ['/..%2f..%2fpackage.json', '/../server/data.json', '/%2e%2e/%2e%2e/package.json', '/..%5c..%5cpackage.json', '/server/data.json', '/.env']) {
      const text = await new Promise(r => request({ port: PORT, path }, q => { let x = ''; q.on('data', d => { x += d }); q.on('end', () => r(x)) }).end())
      assert.doesNotMatch(text, /"dependencies"|auditLog|SUPABASE/, path)
    }
  })
})

describe('startup', () => {
  const exitOf = env => new Promise(r => {
    const p = launch({ PORT: '3978', ...env })
    const t = setTimeout(() => { p.kill('SIGKILL'); r('running') }, 4000)
    p.once('exit', c => { clearTimeout(t); r(c) })
  })
  test('production refuses weak, missing or malformed secrets', async () => {
    assert.equal(await exitOf({ ADMIN_PASSWORD: '1234' }), 1)
    assert.equal(await exitOf({ ADMIN_PASSWORD: '' }), 1)
    assert.equal(await exitOf({ OPERATOR_PASSWORD: 'short' }), 1)
    assert.equal(await exitOf({ OPERATOR_PASSWORD: 'sixsix' }), 'running') // 6 is enough
    assert.equal(await exitOf({ SESSION_SECRET: 'short' }), 1)
    assert.equal(await exitOf({ ADMIN_PASSWORD_HASH: 'nonsense' }), 1)
    assert.equal(await exitOf({ OPERATOR_PASSWORD: PASSWORDS.admin }), 1)
    assert.equal(await exitOf({ SUPABASE_URL: 'http://localhost:1' }), 1)
  })
  test('a damaged data file stops the server instead of being overwritten', async () => {
    const file = join(dir, 'damaged.json')
    writeFileSync(file, '{ not json')
    assert.equal(await exitOf({ DATA_FILE: file }), 1)
  })
})

// Keep last: restarts the server.
describe('restart', () => {
  test('data, sessions and tracking codes survive; changed passwords end sessions', async () => {
    const cookie = await login('admin')
    const s = await connect({ cookie })
    await call(s, 'counter:update', { counterId: 2, name: 'Renamed Room' })
    const t = await call(s, 'ticket:take', { categoryId: 'surgery' })
    const screen = await login('screen')
    const signedOut = await login('screen')
    await post('/api/logout', {}, { cookie: signedOut })
    await call(s, 'settings:update', { theme: 'dark' }) // forces a save
    await stop()
    await start()
    const again = await connect({ cookie })
    assert.equal(again.state.role, 'admin')
    assert.equal((await connect({ cookie: screen })).state.role, 'screen')
    assert.equal((await connect({ cookie: signedOut })).state.role, 'public') // still signed out
    const justOut = await login('screen')
    await post('/api/logout', {}, { cookie: justOut })
    await stop() // killed at once: the sign-out must already be saved
    await start()
    assert.equal((await connect({ cookie: justOut })).state.role, 'public')
    assert.ok(again.state.counters.some(c => c.name === 'Renamed Room'))
    assert.equal((await get('/api/ticket/' + t.trackCode)).status, 200)
    await stop()
    ENV.ADMIN_PASSWORD = 'a-brand-new-password'
    await start()
    assert.equal((await get('/api/tickets', cookie)).status, 401)
  })
})
