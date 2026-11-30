// Input validation. Every client message passes through these before it can
// touch server state.
export class Invalid extends Error {}
const bad = msg => { throw new Invalid(msg) }

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g

export const str = ({ min = 0, max = 200, pattern } = {}) => v => {
  if (typeof v !== 'string') bad('must be text')
  // toWellFormed replaces half emoji, which Postgres refuses to store.
  const s = v.toWellFormed().replace(CONTROL, '').trim()
  if (s.length < min) bad('is required')
  if (s.length > max) bad(`is too long (max ${max})`)
  if (pattern && !pattern.test(s)) bad('has an invalid format')
  return s
}

export const int = ({ min = 0, max = 1_000_000 } = {}) => v =>
  Number.isInteger(v) && v >= min && v <= max ? v : bad(`must be a whole number from ${min} to ${max}`)

export const num = ({ min, max }) => v =>
  typeof v === 'number' && v >= min && v <= max ? v : bad(`must be a number from ${min} to ${max}`)

export const bool = v => typeof v === 'boolean' ? v : bad('must be true or false')

export const oneOf = (...list) => v => list.includes(v) ? v : bad(`must be one of: ${list.join(', ')}`)

export const arr = (item, { min = 0, max = 100 } = {}) => v => {
  if (!Array.isArray(v) || v.length < min || v.length > max) bad(`must be a list of ${min}-${max} items`)
  return v.map(item)
}

export const opt = f => v => (v === undefined || v === null ? undefined : f(v))

export const obj = shape => v => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) bad('must be an object')
  const out = {}
  for (const [k, f] of Object.entries(shape)) {
    try {
      const val = f(Object.hasOwn(v, k) ? v[k] : undefined)
      if (val !== undefined) out[k] = val
    } catch (e) {
      if (e instanceof Invalid) bad(`${k} ${e.message}`)
      throw e
    }
  }
  return out
}

export const color = str({ pattern: /^#([0-9a-f]{3}|[0-9a-f]{6})$/i, max: 7 })

export const httpUrl = ({ allowEmpty = false } = {}) => v => {
  const s = str({ max: 2000 })(v)
  if (!s && allowEmpty) return ''
  let protocol
  try { protocol = new URL(s).protocol } catch { bad('must start with http:// or https://') }
  return protocol === 'http:' || protocol === 'https:' ? s : bad('must start with http:// or https://')
}

const LANGS = ['en', 'ar', 'ur', 'fr']
const voiceText = obj({ en: opt(str({ max: 300 })), ar: opt(str({ max: 300 })) })

// A selection of Google's Chirp 3: HD voices; each one speaks Arabic and English.
const VOICES = ['Aoede', 'Kore', 'Leda', 'Zephyr', 'Sulafat', 'Charon', 'Fenrir', 'Orus', 'Puck', 'Iapetus']

const SETTINGS = {
  soundTheme: str({ max: 40, pattern: /^[\w-]+$/ }),
  languages: arr(oneOf(...LANGS), { min: 1, max: 4 }),
  uiLang: oneOf(...LANGS),
  volume: num({ min: 0, max: 1 }),
  theme: oneOf('light', 'dark'),
  accentColor: color,
  logoUrl: httpUrl({ allowEmpty: true }),
  mediaSlides: arr(httpUrl(), { max: 50 }),
  signageInterval: int({ min: 1, max: 3600 }),
  idleTimeout: int({ min: 0, max: 1440 }),
  smartRouting: bool,
  floorMapEnabled: bool,
  voiceQuality: oneOf('natural', 'basic'),
  voiceName: oneOf(...VOICES),
  backgroundTheme: oneOf('none', 'particles', 'waves', 'gradient', 'aurora'),
  customCSS: str({ max: 20000 }),
  displayLayout: oneOf('classic', 'minimal', 'list', 'spotlight', 'board', 'news'), // src/utils/layouts.js
  voiceTexts: obj({ next: opt(voiceText), recall: opt(voiceText) }),
}

const LABELS = {
  logoUrl: 'Logo URL', mediaSlides: 'Slide', customCSS: 'Custom CSS',
  signageInterval: 'Slide interval', idleTimeout: 'Idle timeout', accentColor: 'Accent color', voiceTexts: 'Announcement text',
}

// Strict: live edits. Unknown or bad values are rejected.
export function parseSettings(input) {
  const out = {}
  for (const [k, v] of Object.entries(input)) {
    if (!Object.hasOwn(SETTINGS, k)) bad('unknown setting')
    try {
      out[k] = SETTINGS[k](v)
    } catch (e) {
      if (e instanceof Invalid) bad(`${LABELS[k] || k} ${e.message}`)
      throw e
    }
  }
  return out
}

// Lenient: stored data. Bad values fall back to the default.
export function cleanSettings(stored) {
  const out = {}
  for (const [k, v] of Object.entries(stored || {})) {
    if (!Object.hasOwn(SETTINGS, k)) continue
    try { out[k] = SETTINGS[k](v) } catch { /* keep the default */ }
  }
  return out
}
