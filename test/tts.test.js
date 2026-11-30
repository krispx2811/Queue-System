// Google is replaced by a stand-in, so nothing leaves this machine.
import { test, before, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { joinToWav, readAudio, trim } from '../server/wav.js'
import { pieces } from '../src/utils/announce.js'

let tts, calls, reply, failFirst, state, stored
const loud = (samples, value = 8000) => { const b = Buffer.alloc(samples * 2); for (let i = 0; i < samples; i++) b.writeInt16LE(value, i * 2); return b }
const wavOf = samples => joinToWav([{ rate: 24000, pcm: loud(samples) }])
const ok = (buffer = wavOf(2400), mimeType = 'audio/wav') => ({ status: 200, body: { candidates: [{ content: { parts: [{ inlineData: { mimeType, data: buffer.toString('base64') } }] } }] } })
const flush = () => new Promise(r => setTimeout(r, 30))

before(async () => {
  Object.assign(process.env, {
    NODE_ENV: 'test', GEMINI_API_KEY: 'fake-gemini-key', TTS_DAILY_REQUEST_LIMIT: '50', TTS_PREPARE_DELAY_MS: '0', SESSION_SECRET: 'x'.repeat(40),
    ADMIN_PASSWORD: 'admin-test-password', OPERATOR_PASSWORD: 'operator-test-password', SUPABASE_URL: '', SUPABASE_SERVICE_KEY: '',
  })
  globalThis.fetch = async (url, options) => {
    const body = JSON.parse(options.body)
    calls.push({ url, headers: options.headers, text: body.contents[0].parts[0].text, voice: body.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName })
    if (failFirst-- > 0) return new Response('{"error":{"message":"busy"}}', { status: 503 })
    return new Response(JSON.stringify(reply.body), { status: reply.status })
  }
  tts = await import('../server/tts.js')
})
let run = 0
beforeEach(() => {
  run++
  calls = []
  failFirst = 0
  reply = ok()
  stored = new Map()
  tts.setLibrary({ get: async k => stored.get(k) || null, put: async (k, v) => { stored.set(k, v) } })
  state = {
    settings: { voiceName: 'V' + run, voiceQuality: 'natural', languages: ['ar', 'en'], voiceTexts: {} }, ttsUsage: { day: '', used: 0 },
    counters: [{ id: 1, name: 'Reception 1' }, { id: 2, name: 'Doctor D1' }], categories: [{ id: 'a', name: 'New Visit', nameAr: 'زيارة جديدة' }],
  }
})

test('a call is made of reusable pieces, in both languages', () => {
  const item = { action: 'next', ticketNumber: 5, counterName: 'Reception 1', category: state.categories[0] }
  assert.deepEqual(pieces({ ...item, lang: 'en' }).map(p => p.text), ['Now serving New Visit,', 'number 5,', 'at Reception 1.'])
  assert.deepEqual(pieces({ ...item, lang: 'ar' }).map(p => p.text), ['زيارة جديدة،', 'رقم ٥،', 'تفضل إلى الاستقبال ١.'])
  assert.deepEqual(pieces({ ...item, lang: 'en', category: null }).map(p => p.text), ['Now serving number 5,', 'at Reception 1.'])
  assert.deepEqual(pieces({ ...item, lang: 'en', voiceTexts: { next: { en: 'Hello! Number {n} to {counter}, thank you' } } }).map(p => p.text), ['Hello! Number 5,', 'to Reception 1,', 'thank you.'])
})

test('a recall needs no new recording of the number or the room', async () => {
  const item = { ticketNumber: 5, counterName: 'Reception 1', category: state.categories[0] }
  for (const lang of ['en', 'ar']) await tts.speak(state, pieces({ ...item, action: 'next', lang }).map(p => p.text), lang)
  assert.equal(calls.length, 6)
  calls = []
  for (const lang of ['en', 'ar']) await tts.speak(state, pieces({ ...item, action: 'recall', lang }).map(p => p.text), lang)
  assert.ok(calls.every(c => /Recalling|تذكير/.test(c.text)), calls.map(c => c.text).join())
  assert.ok(calls.length <= 2)
})

test('pieces are joined into one playable file', async () => {
  const wav = await tts.speak(state, ['one,', 'two.'], 'en')
  const { rate, pcm } = readAudio(wav)
  assert.equal(rate, 24000)
  assert.equal(pcm.length, 2 * 2400 * 2 + Math.round(24000 * 0.06) * 2)
})

test('the key is sent in a header, never in the address', async () => {
  await tts.speak(state, ['hello'], 'en')
  assert.equal(calls[0].headers['x-goog-api-key'], 'fake-gemini-key')
  assert.doesNotMatch(calls[0].url, /fake-gemini-key/)
  assert.match(calls[0].url, /gemini-3\.8-flash-lite-tts:generateContent$/)
})

test('recordings are kept and reused after a restart', async () => {
  await tts.speak(state, ['kept'], 'en')
  await flush()
  assert.equal(stored.size, 1)
  const copy = { ...state, settings: { ...state.settings, voiceName: 'other' } }
  for (const v of stored.values()) tts.setLibrary({ get: async () => v, put: async () => {} })
  calls = []
  await tts.speak(copy, ['kept'], 'en')
  assert.equal(calls.length, 0)
})

test('one brief failure is retried and never heard', async () => {
  failFirst = 1
  await tts.speak(state, ['brief'], 'en')
  assert.equal(calls.length, 2)
  assert.equal(tts.voiceUsage(state).problem, null)
})

test('a lasting failure is shown to the admin until it works again', async () => {
  failFirst = 2
  await assert.rejects(tts.speak(state, ['lasting'], 'en'))
  assert.match(tts.voiceUsage(state).problem.message, /busy/)
  await tts.speak(state, ['lasting'], 'en')
  assert.equal(tts.voiceUsage(state).problem, null)
})

test('a refused key is not retried and never shown', async () => {
  reply = { status: 403, body: { error: { message: 'bad key' } } }
  await assert.rejects(tts.speak(state, ['refused'], 'en'), e => /bad key/.test(e.message) && !/fake-gemini-key/.test(e.message))
  assert.equal(calls.length, 1)
})

test('silence and answers without sound are rejected, not kept', async () => {
  reply = ok(joinToWav([{ rate: 24000, pcm: Buffer.alloc(4800) }]))
  await assert.rejects(tts.speak(state, ['quiet'], 'en'))
  reply = { status: 200, body: { candidates: [{ finishReason: 'OTHER' }] } }
  await assert.rejects(tts.speak(state, ['nothing'], 'en'))
  await flush()
  assert.equal(stored.size, 0)
})

test('raw audio is accepted and silence is trimmed', () => {
  const pcm = Buffer.concat([Buffer.alloc(24000 * 2), loud(2400), Buffer.alloc(24000 * 2)])
  const t = trim(readAudio(pcm, 'audio/L16;codec=pcm;rate=24000'))
  assert.equal(t.pcm.length / 2, 2400 + 2 * Math.round(24000 * 0.06))
})

test('bad requests are refused before reaching Google', async () => {
  for (const [texts, lang] of [['x', 'en'], [[], 'en'], [null, 'en'], [[''], 'en'], [[5], 'en'], [['x'.repeat(401)], 'en'], [Array(9).fill('a'), 'en'], [['hi'], 'xx'], [['hi'], '__proto__'], [['hi'], undefined]]) {
    await assert.rejects(tts.speak(state, texts, lang), { status: 400 })
  }
  assert.equal(calls.length, 0)
})

test('taking a ticket prepares its number; rooms are prepared in the background', async () => {
  tts.prepareTicket(state, { number: 7, categoryId: 'a' })
  await flush()
  assert.deepEqual(calls.map(c => c.text).sort(), ['Now serving New Visit,', 'number 7,', 'رقم ٧،', 'زيارة جديدة،'].sort())
  await tts.prepareRooms(state)
  assert.ok(calls.some(c => c.text === 'at Doctor D1.'))
  calls = []
  for (const lang of ['en', 'ar']) await tts.speak(state, pieces({ action: 'next', lang, ticketNumber: 7, counterName: 'Doctor D1', category: state.categories[0] }).map(p => p.text), lang)
  assert.equal(calls.length, 0) // the call itself is instant
})

test('the daily safety limit holds', async () => {
  state.ttsUsage = { day: tts.quotaDay(), used: 50 }
  await assert.rejects(tts.speak(state, ['over'], 'en'), { status: 429 })
  assert.equal(calls.length, 0)
})

// Keep last: pauses the module.
test('when the free limit is used up it stops asking, and what is recorded still plays', async () => {
  await tts.speak(state, ['known'], 'en')
  reply = { status: 429, body: { error: { details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] } } }
  await assert.rejects(tts.speak(state, ['new one'], 'en'), { status: 429 })
  calls = []
  await assert.rejects(tts.speak(state, ['another'], 'en'), { status: 429 })
  assert.equal(calls.length, 0)
  assert.ok(tts.voiceUsage(state).pausedUntil > Date.now())
  assert.ok((await tts.speak(state, ['known'], 'en')).length > 44)
})
