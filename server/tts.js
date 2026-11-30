// Google's natural voices through the Gemini API (key from AI Studio; the free
// tier needs no billing). Every short piece is recorded once, kept in the
// database and reused, so the free daily limit goes a long way and repeated
// calls sound identical. Callers must already have checked the user is signed in.
import { createHash } from 'crypto'
import { config } from './config.js'
import { readAudio, trim, joinToWav } from './wav.js'
import { pieces } from '../src/utils/announce.js'

const LANGS = ['en', 'ar']
const MAX_TEXT = 400
const MAX_PIECES = 8
const memory = new Map() // key -> Promise<{ rate, pcm }>
let library = { get: async () => null, put: async () => {} } // long-term storage, see persistence.js
export const setLibrary = lib => { library = lib }

export class TtsError extends Error {
  constructor(status, message) { super(message); this.status = status }
}

// Google counts a day in Pacific time.
const pacific = (now, options) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', ...options }).format(now)
export const quotaDay = (now = new Date()) => pacific(now, { year: 'numeric', month: '2-digit', day: '2-digit' })
function untilNextQuotaDay(now = new Date()) {
  const [h, m] = pacific(now, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).split(':').map(Number)
  return ((24 - h) * 60 - m) * 60_000
}

let pausedUntil = 0 // Google said no more for now
let lastProblem = null // shown to admins, so a switch to the basic voice can be explained

export function voiceUsage({ ttsUsage }) {
  return {
    used: ttsUsage.day === quotaDay() ? ttsUsage.used : 0,
    pausedUntil: pausedUntil > Date.now() ? pausedUntil : 0,
    problem: lastProblem,
  }
}

async function request(text, voice) {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${config.geminiModel}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': config.geminiKey },
    body: JSON.stringify({
      contents: [{ parts: [{ text }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
      },
    }),
    signal: AbortSignal.timeout(25_000),
  })
  const body = await res.json().catch(() => ({}))
  if (res.status === 429) {
    const details = JSON.stringify(body.error?.details || '')
    const seconds = Number(/"retryDelay":"(\d+)/.exec(details)?.[1])
    pausedUntil = Date.now() + (/PerDay/i.test(details) ? untilNextQuotaDay() : (seconds || 30) * 1000)
    throw Object.assign(new Error("Google's free limit is used up for now"), { final: true })
  }
  const part = body.candidates?.[0]?.content?.parts?.find(p => p.inlineData)?.inlineData
  if (!res.ok || !part) {
    const err = new Error(`Google voice ${res.status}: ${body.error?.message || body.candidates?.[0]?.finishReason || 'no audio returned'}`)
    err.final = res.status >= 400 && res.status < 500
    throw err
  }
  return trim(readAudio(Buffer.from(part.data, 'base64'), part.mimeType))
}

async function record(state, text, voice) {
  if (pausedUntil > Date.now()) throw new TtsError(429, "Google's free limit is used up for now")
  const day = quotaDay()
  if (state.ttsUsage.day !== day) Object.assign(state.ttsUsage, { day, used: 0 })
  if (state.ttsUsage.used >= config.ttsDailyRequests) throw new TtsError(429, 'daily voice limit reached')
  try {
    state.ttsUsage.used++
    const clip = await request(text, voice).catch(async e => {
      if (e.final) throw e
      await new Promise(r => setTimeout(r, 400)) // a moment's trouble should not be heard
      return request(text, voice)
    })
    lastProblem = null
    return clip
  } catch (e) {
    lastProblem = { at: Date.now(), message: e.message }
    throw e.final && pausedUntil > Date.now() ? new TtsError(429, e.message) : e
  }
}

function clip(state, text, lang) {
  const voice = state.settings.voiceName
  const key = createHash('sha256').update([config.geminiModel, voice, lang, text].join('|')).digest('hex')
  const known = memory.get(key)
  if (known) {
    memory.delete(key) // move to the end so the oldest unused one is dropped first
    memory.set(key, known)
    return known
  }
  const job = (async () => {
    const stored = await library.get(key).catch(() => null)
    if (stored) return stored
    const made = await record(state, text, voice)
    library.put(key, made).catch(e => console.warn('Could not keep a voice recording:', e.message))
    return made
  })()
  memory.set(key, job)
  if (memory.size > 600) memory.delete(memory.keys().next().value)
  job.catch(() => memory.delete(key))
  return job
}

// Speak `texts` one after another as a single WAV.
export async function speak(state, texts, lang) {
  const list = Array.isArray(texts) ? texts.map(t => (typeof t === 'string' ? t.trim() : '')) : []
  if (!list.length || list.length > MAX_PIECES || list.some(t => !t)) throw new TtsError(400, 'text required')
  if (list.join('').length > MAX_TEXT) throw new TtsError(400, `text too long (max ${MAX_TEXT})`)
  if (!LANGS.includes(lang)) throw new TtsError(400, 'language not supported')
  if (!config.geminiKey) throw new TtsError(503, 'voice not configured')
  return joinToWav(await Promise.all(list.map(t => clip(state, t, lang))))
}

const wanted = state => config.geminiKey && state.settings.voiceQuality === 'natural' && pausedUntil < Date.now()
const languages = state => state.settings.languages.filter(l => LANGS.includes(l))

// Record a patient's number as soon as they take a ticket, so it is ready when called.
export function prepareTicket(state, ticket) {
  if (!wanted(state)) return
  const category = state.categories.find(c => c.id === ticket.categoryId)
  for (const lang of languages(state)) {
    for (const p of pieces({ action: 'next', lang, ticketNumber: ticket.number, category, voiceTexts: state.settings.voiceTexts })) {
      if (!p.room) clip(state, p.text, lang).catch(() => {})
    }
  }
}

// Record room names and recall wordings, gently, one at a time.
let preparing = false
export async function prepareRooms(state) {
  if (preparing || !wanted(state)) return
  preparing = true
  try {
    const todo = new Map()
    for (const lang of languages(state)) {
      for (const action of ['next', 'recall']) {
        for (const counter of state.counters) {
          for (const category of state.categories) {
            const list = pieces({ action, lang, ticketNumber: 1, counterName: counter.name, category, voiceTexts: state.settings.voiceTexts })
            for (const p of list) todo.set(`${lang}|${p.text}`, [p.text, lang])
          }
        }
      }
    }
    for (const [text, lang] of todo.values()) {
      if (!wanted(state)) break
      const before = state.ttsUsage.used
      await clip(state, text, lang).catch(() => {})
      // Only pause after asking Google; kept recordings need no waiting.
      if (state.ttsUsage.used !== before) await new Promise(r => setTimeout(r, config.ttsPrepareDelay))
    }
  } finally {
    preparing = false
  }
}
