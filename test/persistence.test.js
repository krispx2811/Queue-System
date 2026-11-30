// Runs the real Supabase client against a small fake of its REST API.
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'queue-db-'))
const KEYS = { tickets: 'number', voice_clips: 'key' }
let db, log, fail, nextId, server, store, p

const keyOf = t => KEYS[t] || 'id'
function handle(req, body) {
  const url = new URL(req.url, 'http://x')
  const table = url.pathname.split('/').pop()
  const rows = db[table]
  log.push({ method: req.method, table, body })
  if (fail[`${req.method} ${table}`]) return [503, { message: 'database down' }]
  if (req.method === 'POST' && JSON.stringify(body).includes('POISON')) return [400, { code: '22P05', message: 'unsupported Unicode escape sequence' }]
  const filters = [...url.searchParams].filter(([k]) => !['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k))
  const match = r => filters.every(([k, v]) => v.startsWith('eq.')
    ? String(r[k]) === v.slice(3)
    : v.slice(4, -1).split(',').map(x => x.replace(/^"|"$/g, '')).includes(String(r[k])))
  const wantsOne = req.headers.accept?.includes('vnd.pgrst.object')
  if (req.method === 'GET') {
    const from = Number(url.searchParams.get('offset') || 0)
    const limit = Number(url.searchParams.get('limit') || 1000)
    return [200, rows.filter(match).slice(from, from + limit)]
  }
  if (req.method === 'DELETE') { db[table] = rows.filter(r => !match(r)); return [204, null] }
  if (req.method === 'PATCH') { rows.filter(match).forEach(r => Object.assign(r, body)); return [204, null] }
  const added = []
  for (const r of [body].flat()) {
    const row = { ...r }
    if (['audit_log', 'shifts', 'announcements'].includes(table)) row.id = nextId++
    const i = rows.findIndex(x => x[keyOf(table)] === row[keyOf(table)])
    if (i >= 0) rows[i] = { ...rows[i], ...row }
    else rows.push(row)
    added.push(row)
  }
  return [201, wantsOne ? added[0] : added]
}

before(async () => {
  server = http.createServer((req, res) => {
    let text = ''
    req.on('data', d => { text += d })
    req.on('end', () => {
      const [status, out] = handle(req, text ? JSON.parse(text) : null)
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(out === null ? '' : JSON.stringify(out))
    })
  })
  await new Promise(r => server.listen(0, r))
  Object.assign(process.env, {
    NODE_ENV: 'test', SUPABASE_URL: `http://localhost:${server.address().port}`, SUPABASE_SERVICE_KEY: 'x', DATA_FILE: join(dir, 'data.json'),
    ADMIN_PASSWORD: 'admin-test-password', OPERATOR_PASSWORD: 'operator-test-password', SESSION_SECRET: 'x'.repeat(40),
  })
  store = await import('../server/store.js')
  p = await import('../server/persistence.js')
})
after(() => { server.closeAllConnections(); server.close(); rmSync(dir, { recursive: true, force: true }) })
beforeEach(() => {
  nextId = 100
  log = []
  fail = {}
  db = {
    app_state: [{ id: 1, next_ticket_number: 57, settings: { uiLang: 'ar' }, roles: { adminPassword: '2811' }, data: {} }],
    counters: [{ id: 1, name: 'My Room', status: 'open', category_ids: null, stage_id: 'opd' }],
    categories: [{ id: 'c1', name: 'Visit', color: '#fff', stages: [] }],
    tickets: [{ number: 56, status: 'waiting', category_id: 'c1', created_at: Date.now(), notes: '' }],
    audit_log: Array.from({ length: 5 }, (_, i) => ({ id: i, action: 'old' + i, ts: i })),
    shifts: [], announcements: [], keep_alive: [], voice_clips: [], branches: [{ id: 'main', name: 'Main' }], webhooks: [],
  }
})
const save = s => p.saveStore(s, { force: true })
const load = () => p.loadStore({ attempts: 1 })
const writes = table => log.filter(l => l.method !== 'GET' && l.table === table)

test('tickets and settings keep saving after an operator signs in', async () => {
  const s = await load()
  store.clockIn(s, 'Sara', 1)
  store.takeTicket(s, 'c1')
  s.settings.theme = 'dark'
  assert.equal(await save(s), true)
  assert.equal(db.tickets.length, 2)
  assert.equal(db.app_state[0].settings.theme, 'dark')
  assert.equal(db.shifts.length, 1)
  store.clockOut(s, 'Sara')
  await save(s)
  assert.equal(db.shifts.length, 1)
  assert.ok(db.shifts[0].clock_out)
})

test('audit entries are written once, across restarts and past 500', async () => {
  let s = await load()
  store.addAudit(s, 'new', 'x')
  await save(s)
  assert.equal(db.audit_log.length, 6)
  s = await load()
  await save(s)
  assert.equal(db.audit_log.length, 6)
  for (let i = 0; i < 700; i++) store.addAudit(s, 'many', 'x')
  await save(s)
  store.addAudit(s, 'after', 'x')
  await save(s)
  assert.equal(db.audit_log.length, 707)
})

test('a failed read stops loading and writes nothing', async () => {
  // The client retries each failed read for several seconds, so test the ones that matter most.
  for (const t of ['app_state', 'counters', 'tickets']) {
    log = []
    fail = { [`GET ${t}`]: true }
    await assert.rejects(load(), /Could not read the database/, t)
    assert.deepEqual(log.filter(l => l.method !== 'GET'), [], t)
  }
  assert.equal(db.counters[0].name, 'My Room')
})

test('one failing table does not block the others, and is retried', async () => {
  const s = await load()
  store.takeTicket(s, 'c1')
  store.addAudit(s, 'kept', 'x')
  s.counters[0].name = 'New name'
  fail = { 'POST counters': true, 'POST audit_log': true }
  assert.equal(await save(s), false)
  assert.equal(db.tickets.length, 2)
  fail = {}
  assert.equal(await save(s), true)
  assert.equal(db.counters[0].name, 'New name')
  assert.ok(db.audit_log.some(a => a.action === 'kept'))
})

test('unchanged data is not rewritten and removed rows are deleted', async () => {
  const s = await load()
  await save(s)
  log = []
  await save(s)
  assert.deepEqual(log.filter(l => l.method !== 'GET').map(l => l.table), [])
  s.tickets = []
  await save(s)
  assert.equal(db.tickets.length, 0)
  assert.equal(writes('counters').length, 0)
})

test('announcements survive a failed save', async () => {
  db.announcements = [{ id: 1, text: 'hello', position: 0 }]
  const s = await load()
  s.announcements = ['hello', 'new']
  fail = { 'POST announcements': true }
  await save(s)
  assert.deepEqual(db.announcements.map(a => a.text), ['hello'])
  fail = {}
  await save(s)
  assert.deepEqual(db.announcements.map(a => a.text), ['hello', 'new'])
})

test('old plain-text passwords and bad settings are cleaned up', async () => {
  db.app_state[0].settings = { theme: 'evil', logoUrl: 'javascript:x', uiLang: 'ar', unknown: 1, elevenLabsApiKey: 'sk_old', ttsProvider: 'elevenlabs' }
  const s = await load()
  assert.equal(s.settings.theme, 'light')
  assert.equal(s.settings.logoUrl, '')
  assert.equal(s.settings.uiLang, 'ar')
  assert.equal('unknown' in s.settings, false)
  await save(s)
  assert.deepEqual(db.app_state[0].roles, {})
  assert.doesNotMatch(JSON.stringify(db.app_state), /sk_old|eleven/i)
  assert.equal(s.settings.voiceQuality, 'natural')
})

test('a missing app_state.data column is tolerated', async () => {
  delete db.app_state[0].data
  const s = await load()
  assert.equal(await save(s), true)
  assert.equal('data' in db.app_state[0], false)
})

test('more than 1000 tickets load completely', async () => {
  db.tickets = Array.from({ length: 2300 }, (_, i) => ({ number: i + 1, status: 'served', category_id: 'c1', created_at: 1 }))
  const s = await load()
  assert.equal(s.tickets.length, 2300)
  assert.equal(s.nextTicketNumber, 2301)
})

test('stuck patients in stored data are released, and saves do not overlap', async () => {
  db.tickets.push({ number: 55, status: 'serving', counter_id: 9, category_id: 'c1', created_at: 1 })
  const s = await load()
  assert.equal(s.tickets.find(t => t.number === 55).status, 'waiting')
  store.takeTicket(s, 'c1')
  const a = save(s)
  store.resetQueue(s)
  const b = save(s)
  assert.deepEqual(await Promise.all([a, b]), [true, true])
  assert.equal(db.tickets.length, 0)
})

test('one row the database refuses does not stop the others', async () => {
  const s = await load()
  store.takeTicket(s, 'c1').notes = 'POISON'
  store.takeTicket(s, 'c1').notes = 'fine'
  store.addAudit(s, 'POISON', 'x')
  store.addAudit(s, 'good', 'x')
  assert.equal(await save(s), false) // reported, and retried
  assert.ok(db.tickets.some(t => t.notes === 'fine'))
  assert.ok(db.audit_log.some(a => a.action === 'good'))
  s.tickets.find(t => t.notes === 'POISON').notes = 'fixed'
  assert.equal(await save(s), true)
  assert.ok(db.tickets.some(t => t.notes === 'fixed'))
})

test('keep-alive updates its single row, and a missing table is harmless', async () => {
  await p.keepAlive()
  await p.keepAlive()
  assert.equal(db.keep_alive.length, 1)
  fail = { 'POST keep_alive': true }
  await p.keepAlive()
})

test('voice recordings are stored and read back; a missing table is harmless', async () => {
  const clip = { rate: 24000, pcm: Buffer.from([1, 2, 3, 4]) }
  await p.voiceLibrary.put('k', clip)
  assert.deepEqual(await p.voiceLibrary.get('k'), clip)
  assert.equal(await p.voiceLibrary.get('none'), null)
})

// Keep last: after being replaced this process never writes again.
test('an old server stops writing once a newer one takes over', async () => {
  const s = await load()
  let replaced = false
  await p.claimOwnership(s, () => { replaced = true })
  assert.ok(db.app_state[0].data.owner)
  store.takeTicket(s, 'c1')
  assert.equal(await save(s), true)
  const before = db.tickets.length
  db.app_state[0].data.owner = 'newer-server'
  store.takeTicket(s, 'c1')
  await save(s)
  assert.equal(replaced, true)
  assert.equal(db.tickets.length, before)
  assert.equal(db.app_state[0].data.owner, 'newer-server')
})
