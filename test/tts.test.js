// Google is replaced by a stand-in, so nothing leaves this machine.
import { test, before, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

let tts, calls, reply, state

before(async () => {
  Object.assign(process.env, {
    NODE_ENV: 'test', GOOGLE_TTS_API_KEY: 'fake-google-key', TTS_MONTHLY_CHAR_LIMIT: '100', SESSION_SECRET: 'x'.repeat(40),
    ADMIN_PASSWORD: 'admin-test-password', OPERATOR_PASSWORD: 'operator-test-password', SUPABASE_URL: '', SUPABASE_SERVICE_KEY: '',
  })
  globalThis.fetch = async (url, options) => {
    calls.push({ url, headers: options.headers, body: JSON.parse(options.body) })
    return new Response(JSON.stringify(reply.body), { status: reply.status })
  }
  tts = await import('../server/tts.js')
})
beforeEach(() => {
  calls = []
  reply = { status: 200, body: { audioContent: Buffer.from('AUDIO').toString('base64') } }
  state = { settings: { voiceName: 'Kore' }, ttsUsage: { month: '', used: 0 } }
})

test('asks Google for the natural voice in the right language', async () => {
  assert.equal((await tts.speak(state, 'الرقم ٥', 'ar')).toString(), 'AUDIO')
  assert.deepEqual(calls[0].body.voice, { languageCode: 'ar-XA', name: 'ar-XA-Chirp3-HD-Kore' })
  assert.equal(calls[0].headers['X-Goog-Api-Key'], 'fake-google-key')
  assert.doesNotMatch(calls[0].url, /fake-google-key/) // keys in addresses end up in logs
  await tts.speak(state, 'Number 5', 'en')
  assert.equal(calls[1].body.voice.name, 'en-US-Chirp3-HD-Kore')
})

test('a repeated announcement is not paid for twice', async () => {
  await Promise.all([tts.speak(state, 'same', 'en'), tts.speak(state, 'same', 'en')])
  await tts.speak(state, 'same', 'en')
  assert.equal(calls.length, 1)
  assert.equal(state.ttsUsage.used, 4)
})

test('stops at the monthly limit and starts again next month', async () => {
  await tts.speak(state, 'a'.repeat(90), 'en')
  await assert.rejects(tts.speak(state, 'b'.repeat(11), 'en'), { status: 429 })
  assert.equal(calls.length, 1)
  state.ttsUsage.month = '2020-01'
  await tts.speak(state, 'c'.repeat(11), 'en')
  assert.equal(state.ttsUsage.used, 11)
})

test('the month follows Google billing time', () => {
  assert.equal(tts.billingMonth(new Date('2026-12-01T05:00:00Z')), '2026-11') // still 30 November in California
  assert.equal(tts.billingMonth(new Date('2026-12-01T09:00:00Z')), '2026-12')
})

test('failures are reported, not cached, and never show the key', async () => {
  reply = { status: 403, body: { error: { message: 'API not enabled' } } }
  await assert.rejects(tts.speak(state, 'retry me', 'en'), e => /API not enabled/.test(e.message) && !/fake-google-key/.test(e.message))
  reply = { status: 200, body: {} }
  await assert.rejects(tts.speak(state, 'retry me', 'en'))
  reply = { status: 200, body: { audioContent: 'QQ==' } }
  assert.equal((await tts.speak(state, 'retry me', 'en')).toString(), 'A')
})

test('bad requests are refused before reaching Google', async () => {
  for (const [text, lang] of [['', 'en'], [null, 'en'], ['x'.repeat(401), 'en'], ['hi', 'xx'], ['hi', undefined], ['hi', '__proto__'], ['hi', 'constructor']]) {
    await assert.rejects(tts.speak(state, text, lang), { status: 400 })
  }
  assert.equal(calls.length, 0)
})
