// Google's natural voices (Chirp 3: HD). Google gives 1 million characters a
// month for free and then charges automatically, so this stops below that; the
// screens fall back to the basic free voice. Repeated announcements are cached
// and cost nothing. Callers must already have checked the user is signed in.
import { config } from './config.js'

const MAX_TEXT = 400
const URL = 'https://texttospeech.googleapis.com/v1/text:synthesize'
const LOCALES = { en: 'en-US', ar: 'ar-XA' }
const cache = new Map() // key -> Promise<Buffer>

export class TtsError extends Error {
  constructor(status, message) { super(message); this.status = status }
}

// Google's billing month follows Pacific time.
export const billingMonth = (now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit' }).format(now)

export function voiceUsage({ ttsUsage }) {
  return { used: ttsUsage.month === billingMonth() ? ttsUsage.used : 0, limit: config.ttsMonthlyChars }
}

async function generate(text, lang, voice) {
  const locale = LOCALES[lang]
  const res = await fetch(URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': config.googleTtsKey },
    body: JSON.stringify({
      input: { text },
      voice: { languageCode: locale, name: `${locale}-Chirp3-HD-${voice}` },
      audioConfig: { audioEncoding: 'MP3' },
    }),
    signal: AbortSignal.timeout(20_000),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok || !body.audioContent) throw new Error(`Google voice ${res.status}: ${body.error?.message || 'no audio returned'}`)
  return Buffer.from(body.audioContent, 'base64')
}

export async function speak(state, rawText, lang) {
  const text = typeof rawText === 'string' ? rawText.trim() : ''
  if (!text) throw new TtsError(400, 'text required')
  if (text.length > MAX_TEXT) throw new TtsError(400, `text too long (max ${MAX_TEXT})`)
  if (!Object.hasOwn(LOCALES, lang)) throw new TtsError(400, 'language not supported')
  if (!config.googleTtsKey) throw new TtsError(503, 'voice not configured')

  const voice = state.settings.voiceName
  const key = `${voice}|${lang}|${text}`
  const hit = cache.get(key)
  if (hit) {
    cache.delete(key) // move to the end so the oldest unused entry is evicted first
    cache.set(key, hit)
    return hit
  }

  const { used, limit } = voiceUsage(state)
  if (used + text.length > limit) throw new TtsError(429, 'monthly voice limit reached')
  state.ttsUsage.month = billingMonth()
  state.ttsUsage.used = used + text.length

  const job = generate(text, lang, voice)
  cache.set(key, job)
  if (cache.size > 500) cache.delete(cache.keys().next().value)
  job.catch(() => cache.delete(key))
  return job
}
