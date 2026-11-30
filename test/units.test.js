import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as q from '../server/store.js'
import { isPublicAddress, safeLookup, redact } from '../server/webhooks.js'
import { createKeyPair, signLicense, validateLicense } from '../server/license.js'
import { ticketsToCSV } from '../src/utils/csv.js'
import { ipKey } from '../server/limits.js'
import { parseSettings, cleanSettings } from '../server/validate.js'
import { DISPLAY_LAYOUTS } from '../src/utils/layouts.js'
import { readableOn, contrast } from '../src/utils/color.js'

const stages = [{ id: 'reception', name: 'Reception' }, { id: 'doctor', name: 'Doctor' }]
const makeState = () => ({
  counters: [1, 2, 7].map(id => ({ id, name: 'C' + id, status: 'open', currentTicket: null, categoryIds: [], stageIds: [], operatorName: '' })),
  categories: [{ id: 'a', name: 'A', prefix: 'A', stages }, { id: 'b', name: 'B', prefix: 'B', stages: [stages[0]] }],
  tickets: [], nextTicketNumber: 1, history: {}, lastResetDay: '', auditLog: [], shifts: [], outbox: { audit: [], shifts: new Set() },
})
const orphans = s => s.tickets.filter(t => t.status === 'serving' && !s.counters.some(c => c.currentTicket === t.number))

test('transfer to a busy counter keeps both patients', () => {
  const s = makeState()
  const [x, y] = [q.takeTicket(s, 'a'), q.takeTicket(s, 'a')]
  q.callNext(s, 1)
  q.callNext(s, 2)
  q.transferTicket(s, x.number, null, 7)
  q.transferTicket(s, y.number, null, 7)
  assert.equal(s.counters[2].currentTicket, x.number)
  assert.deepEqual([y.status, y.forcedCounterId], ['waiting', 7])
  assert.deepEqual(orphans(s), [])
})

test('changing category keeps the stage valid', () => {
  const s = makeState()
  const t = q.takeTicket(s, 'a')
  t.currentStage = 1
  q.transferTicket(s, t.number, 'b')
  assert.equal(t.currentStage, 0)
})

test('deleting a counter releases its patients; the last counter stays', () => {
  const s = makeState()
  const t = q.takeTicket(s, 'a')
  q.callNext(s, 1)
  const r = q.takeTicket(s, 'a')
  r.forcedCounterId = 1
  q.deleteCounter(s, 1)
  assert.deepEqual([t.status, t.counterId, r.forcedCounterId], ['waiting', null, null])
  q.deleteCounter(s, 2)
  assert.equal(q.deleteCounter(s, 7), null)
  assert.equal(s.counters.length, 1)
})

test('weekly and monthly charts survive resets, without patient data', () => {
  const s = makeState()
  const t = q.takeTicket(s, 'a')
  t.notes = 'Private Name'
  q.callNext(s, 1)
  q.completeTicket(s, 1)
  q.resetQueue(s)
  q.takeTicket(s, 'a')
  q.resetQueue(s) // second reset the same day adds up
  q.takeTicket(s, 'a')
  assert.deepEqual([q.getAdvancedAnalytics(s).weeklyTrends.at(-1).issued, q.getAdvancedAnalytics(s).weeklyTrends.at(-1).served], [3, 1])
  assert.equal(q.getMonthlyAnalytics(s).monthlyTrends.at(-1).issued, 3)
  assert.equal(q.getMonthlyAnalytics(s).waitHistogram.buckets[0], 1)
  assert.doesNotMatch(JSON.stringify(s.history), /Private/)
})

test('daily reset runs once a day, even after sleeping through 1 AM', () => {
  const s = makeState()
  const at = (d, h) => new Date(2026, 0, d, h)
  assert.equal(q.dailyResetDue(s, at(1, 12)), false) // first run never wipes
  assert.equal(q.dailyResetDue(s, at(2, 0)), false) // before 1 AM
  assert.equal(q.dailyResetDue(s, at(2, 1)), true)
  assert.equal(q.dailyResetDue(s, at(2, 1)), false)
  assert.equal(q.dailyResetDue(s, at(3, 9)), true) // slept, woke at 9
  assert.equal(q.dailyResetDue(s, at(3, 10)), false)
})

test('private addresses are never public', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.31.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::', '::1',
    '::ffff:127.0.0.1', '::ffff:7f00:1', 'fe80::1', 'fd00::1', 'ff02::1', '64:ff9b::7f00:1', '2002:7f00:1::', '2001:0:1::1', 'x']) {
    assert.equal(isPublicAddress(ip), false, ip)
  }
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700::1111']) assert.equal(isPublicAddress(ip), true, ip)
})

test('a name that resolves to an internal address is refused when connecting', async () => {
  for (const all of [true, false]) {
    const err = await new Promise(r => safeLookup('localhost', { all }, r))
    assert.match(err.message, /not allowed/)
  }
})

test('webhook data carries no names or tracking codes', () => {
  assert.deepEqual(redact({ ticket: { number: 1, notes: 'Name', trackCode: 'X' }, list: [{ notes: 'N' }] }), { ticket: { number: 1 }, list: [{}] })
})

test('licenses cannot be forged or altered', () => {
  const real = createKeyPair()
  const other = createKeyPair()
  const good = signLicense(real.privateKey, 'Clinic')
  assert.equal(validateLicense(good, real.publicKey), true)
  assert.equal(validateLicense(signLicense(other.privateKey, 'Clinic'), real.publicKey), false)
  const [tag, , sig] = good.split('.')
  assert.equal(validateLicense(`${tag}.${Buffer.from('{"customer":"Evil"}').toString('base64url')}.${sig}`, real.publicKey), false)
  assert.equal(validateLicense(signLicense(real.privateKey, 'Clinic', '2020-01-01'), real.publicKey), false)
  for (const bad of ['', null, 'QS-KJHG-JHGF-HGFE-GFED-STUV', 'QS2..', {}]) assert.equal(validateLicense(bad, real.publicKey), false)
  assert.equal(validateLicense('', ''), true) // licensing off
})

test('CSV export neutralises formulas and quotes everything', () => {
  const csv = ticketsToCSV([{ number: 1, categoryId: 'a', status: 'served', createdAt: 0, notes: '=HYPERLINK("http://x")' }], [{ id: 'a', name: '@evil, "cat"' }])
  assert.ok(csv.includes(`"'=HYPERLINK(""http://x"")"`))
  assert.ok(csv.includes(`"'@evil, ""cat"""`))
})

test('kiosk, ticket and tracking agree on the wait, per stage', () => {
  const s = makeState()
  assert.deepEqual(q.getCategoryWaitTimes(s).a, { waiting: 0, estWaitMin: 0 })
  const first = q.takeTicket(s, 'a')
  assert.deepEqual(q.getTicketPosition(s, first), { position: 1, estimatedWait: 0 })
  // Both visit types start at Reception, so they share one line.
  const kiosk = q.getCategoryWaitTimes(s).b
  const second = q.takeTicket(s, 'b')
  assert.equal(q.getTicketPosition(s, second).position, 2)
  assert.equal(q.getTicketPosition(s, second).estimatedWait, kiosk.estWaitMin)
  // Moving on puts a patient in the next stage's line.
  first.currentStage = 1
  assert.equal(q.getTicketPosition(s, second).position, 1)
  const third = q.takeTicket(s, 'a')
  third.currentStage = 1
  assert.equal(q.getTicketPosition(s, third).position, 2)
})

test('the estimate uses real service times and the number of open counters', () => {
  const s = makeState()
  s.counters.forEach(c => { c.stageIds = ['doctor'] })
  s.counters[0].stageIds = ['reception']
  const now = Date.now()
  for (let i = 0; i < 4; i++) {
    const t = q.takeTicket(s, 'a')
    Object.assign(t, { status: 'served', currentStage: 1, calledAt: now - 600_000, completedAt: now,
      stageHistory: [{ stage: 0, calledAt: now - 1_000_000, completedAt: now - 700_000 }] })
  }
  for (let i = 0; i < 5; i++) q.takeTicket(s, 'a')
  const last = s.tickets.at(-1)
  assert.equal(q.getTicketPosition(s, last).estimatedWait, 20) // 4 ahead x 5 min, 1 counter
  s.tickets.slice(-5).forEach(t => { t.currentStage = 1 })
  assert.equal(q.getTicketPosition(s, last).estimatedWait, 20) // 4 ahead x 10 min, 2 counters
})

test('addresses are grouped for rate limits', () => {
  assert.equal(ipKey('203.0.113.9'), '203.0.113.9')
  assert.equal(ipKey('::ffff:203.0.113.9'), '203.0.113.9')
  assert.equal(ipKey('2001:db8:1:2::1'), ipKey('2001:0db8:0001:0002:aaaa:bbbb:cccc:dddd'))
  assert.notEqual(ipKey('2001:db8:1:2::1'), ipKey('2001:db8:1:3::1'))
})

test('any chosen color is made readable', () => {
  for (const c of ['#fbbf24', '#34d399', '#4f8ff7', '#ffffff', '#000000', '#ec4899', '#abc']) {
    for (const bg of ['#ffffff', '#f0f0f2', '#19191f']) assert.ok(contrast(readableOn(c, bg), bg) >= 4.5, `${c} on ${bg}`)
  }
})

test('the server accepts exactly the layouts the app offers', () => {
  for (const { id } of DISPLAY_LAYOUTS) assert.equal(parseSettings({ displayLayout: id }).displayLayout, id)
  assert.throws(() => parseSettings({ displayLayout: 'orbit' }))
  assert.deepEqual(cleanSettings({ displayLayout: 'orbit' }), {}) // falls back to the default
})

test('no secrets in the source code', () => {
  for (const root of ['server', 'src']) {
    for (const f of readdirSync(root, { recursive: true }).filter(n => /\.(js|jsx)$/.test(n))) {
      const text = readFileSync(join(root, f), 'utf8')
      assert.doesNotMatch(text, /sk_[0-9a-f]{30,}|eyJ[\w-]{30,}\.|sb_secret_/, f)
      assert.doesNotMatch(text, /PASSWORD\s*=\s*['"][^'"]+['"]/, f)
    }
  }
})
