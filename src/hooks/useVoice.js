import { getLangCode } from '../utils/i18n'

// One audio element for everything. Browsers (Safari and TV browsers above all)
// only allow sound from an element that has been started by a tap, so the one
// that was unlocked must be the one that is used.
let player = null
let stopCurrent = null

function getPlayer() {
  player ||= new Audio()
  return player
}

const SILENCE = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA'
export function unlockVoice() {
  const audio = getPlayer()
  if (stopCurrent) return // already speaking, so already unlocked
  audio.src = SILENCE
  audio.play().catch(() => {})
}

export function stopAll() {
  window.speechSynthesis?.cancel()
  stopCurrent?.()
}

class Blocked extends Error {} // the browser wants a tap first
class Broken extends Error {} // this audio cannot be played

// Resolves when finished or stopped.
function play(src) {
  return new Promise((resolve, reject) => {
    const audio = getPlayer()
    stopCurrent?.()
    // If the browser stalls, carry on with the next announcement.
    let limit = setTimeout(() => { audio.pause(); done() }, 30000)
    const done = err => {
      if (stopCurrent !== stop) return
      stopCurrent = null
      clearTimeout(limit)
      audio.onended = audio.onerror = audio.onloadedmetadata = null
      if (err) reject(err)
      else resolve()
    }
    const stop = () => { audio.pause(); done() }
    stopCurrent = stop
    audio.onended = () => done()
    audio.onerror = () => done(new Broken('cannot play this audio'))
    audio.onloadedmetadata = () => {
      if (!Number.isFinite(audio.duration)) return
      clearTimeout(limit)
      limit = setTimeout(() => { audio.pause(); done() }, audio.duration * 1000 + 4000)
    }
    audio.src = src
    audio.volume = 1
    audio.play().catch(e => done(e.name === 'NotAllowedError' ? new Blocked('tap needed') : e.name === 'AbortError' ? undefined : new Broken(e.message)))
  })
}

const wait = ms => new Promise(r => setTimeout(r, ms))

// ---- Google's natural voice, through the server (which holds the key) ----
const ready = new Map() // voice|lang|text -> object URL, so repeats sound identical
const keyOf = (lang, texts, settings) => [settings.voiceName, lang, ...texts].join('|')

async function fetchNatural(part, settings) {
  const key = keyOf(part.lang, part.texts, settings)
  if (ready.has(key)) return ready.get(key)
  // A brief failure must not change the voice, so try a few times first.
  for (let attempt = 0; ; attempt++) {
    let status = 0
    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ texts: part.texts, lang: part.lang }),
        signal: AbortSignal.timeout?.(40000),
      })
      status = res.status
      if (res.ok) {
        const url = URL.createObjectURL(await res.blob())
        ready.set(key, url)
        if (ready.size > 80) {
          const [oldKey, oldUrl] = ready.entries().next().value
          ready.delete(oldKey)
          URL.revokeObjectURL(oldUrl)
        }
        return url
      }
    } catch { /* network problem: worth another try */ }
    // 4xx will not get better by asking again
    if ((status >= 400 && status < 500) || attempt >= 2) throw new Error(`natural voice unavailable (${status || 'no connection'})`)
    await wait(attempt ? 1500 : 500)
  }
}

// ---- Basic free voice, only when the natural one is off or unavailable ----
async function speakBasic({ texts, lang }) {
  const text = texts.join(' ')
  try {
    await play(`https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${lang}&q=${encodeURIComponent(text)}`)
  } catch (e) {
    if (e instanceof Blocked) throw e
    await speakRobot(text, lang)
  }
}

function speakRobot(text, lang) {
  return new Promise(resolve => {
    if (!window.speechSynthesis) { resolve(); return }
    window.speechSynthesis.cancel()
    const langCode = getLangCode(lang)
    const u = new SpeechSynthesisUtterance(text)
    u.lang = langCode
    u.rate = 0.9
    const voices = window.speechSynthesis.getVoices().filter(v => v.lang.startsWith(langCode.split('-')[0]))
    const best = voices.find(v => /Google|Microsoft|Premium|Enhanced|Natural|Samira|Majed|Maged/i.test(v.name)) || voices[0]
    if (best) u.voice = best
    const timer = setTimeout(resolve, 10000)
    u.onend = u.onerror = () => { clearTimeout(timer); resolve() }
    window.speechSynthesis.speak(u)
  })
}

// Speak one announcement: [{ lang, texts, instead }]. All its languages use the
// same kind of voice. `instead` is another wording that may already be prepared
// (the first call, for a recall) and is better than a different voice.
export async function speakAnnouncement(parts, settings = {}) {
  let urls = null
  if (settings.voiceQuality !== 'basic' && settings.hasNaturalVoice) {
    const got = await Promise.allSettled(parts.map(p => fetchNatural(p, settings)))
    const found = got.map((r, i) => r.value
      || (parts[i].instead && ready.get(keyOf(parts[i].lang, parts[i].instead, settings))))
    if (found.every(Boolean)) urls = found
    else console.warn('Using the basic voice:', got.find(r => r.reason)?.reason.message)
  }
  try {
    for (const [i, part] of parts.entries()) {
      if (i) await wait(800)
      if (urls) await play(urls[i])
      else await speakBasic(part)
    }
  } catch (e) {
    // Not a reason to change voice: the screen asks for a tap instead.
    if (e instanceof Blocked) window.dispatchEvent(new Event('voice-blocked'))
    else throw e
  }
}

export async function testSpeak(text, lang, settings = {}) {
  stopAll()
  await speakAnnouncement([{ texts: Array.isArray(text) ? text : [text], lang }], settings)
}
