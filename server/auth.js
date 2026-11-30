// Password checking, signed session cookies and tracking codes.
import { scrypt, randomBytes, timingSafeEqual, createHmac } from 'crypto'
import { promisify } from 'util'
import { config } from './config.js'

const scryptAsync = promisify(scrypt)
export const COOKIE = 'queue_session'
export const RANK = { public: 0, kiosk: 1, screen: 2, operator: 3, admin: 4 }
const HOUR = 3600_000
// Screens (TVs, kiosks) stay signed in until signed out or the screen password
// changes. Staff sign-ins end after 12 hours.
const LIFETIME = { kiosk: null, screen: null, operator: 12 * HOUR, admin: 12 * HOUR }
// Browsers refuse cookies older than about 400 days, so screens renew theirs.
const LONGEST_COOKIE = 400 * 24 * HOUR
export const cookieAge = role => LIFETIME[role] ?? LONGEST_COOKIE

async function hashPassword(password) {
  const salt = randomBytes(16)
  const key = await scryptAsync(password, salt, 64)
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`
}

async function verifyPassword(password, stored) {
  const [, salt, hash] = stored.split('$')
  const key = await scryptAsync(password, Buffer.from(salt, 'hex'), 64)
  return timingSafeEqual(key, Buffer.from(hash, 'hex'))
}

const mac = (purpose, text) => createHmac('sha256', config.sessionSecret).update(`${purpose}:${text}`).digest()

// Plain passwords are hashed at startup. `version` ties sessions to the
// password, so changing a password signs out everyone with that role.
const roles = []
for (const role of ['admin', 'operator', 'screen', 'kiosk']) {
  const c = config.credentials[role]
  if (!c) continue
  roles.push({
    role,
    hash: c.hash || await hashPassword(c.password),
    version: mac('version', c.hash || c.password).toString('hex').slice(0, 16),
  })
}

export async function checkPassword(password) {
  // Check every role each time so timing does not reveal which one matched.
  const hits = await Promise.all(roles.map(r => verifyPassword(password, r.hash)))
  return roles.find((_, i) => hits[i])?.role || null
}

// Signed-out sessions, kept in the saved state so that signing out still counts
// after a restart. The value is the expiry time, or for sessions that never
// expire the password version: once that password changes, the entry is moot.
let revoked = {}
export function trackRevocations(store) { revoked = store }
function pruneRevoked() {
  const now = Date.now()
  for (const [sid, until] of Object.entries(revoked)) {
    const over = typeof until === 'number' ? until < now : !roles.some(r => r.version === until)
    if (over) delete revoked[sid]
  }
}
setInterval(pruneRevoked, HOUR).unref()

export function createSession(role) {
  const session = {
    role,
    sid: randomBytes(12).toString('base64url'),
    exp: LIFETIME[role] ? Date.now() + LIFETIME[role] : 0, // 0 = no expiry
    v: roles.find(r => r.role === role).version,
  }
  const body = Buffer.from(JSON.stringify(session)).toString('base64url')
  return { token: `${body}.${mac('session', body).toString('base64url')}`, session }
}

export const readCookie = (cookies, name) =>
  (cookies || '').split(';').map(s => s.trim()).find(s => s.startsWith(name + '='))?.slice(name.length + 1)

// A browser that has signed in before carries a signed device id. Its password
// attempts are counted separately, so a stranger on the same wifi who types
// wrong passwords cannot lock staff out.
export const DEVICE_COOKIE = 'queue_device'
export function newDevice() {
  const id = randomBytes(12).toString('base64url')
  return `${id}.${mac('device', id).toString('base64url')}`
}
export function readDevice(cookies) {
  const [id, sig] = (readCookie(cookies, DEVICE_COOKIE) || '').split('.')
  if (!id || !sig) return null
  const expected = mac('device', id)
  const given = Buffer.from(sig, 'base64url')
  return given.length === expected.length && timingSafeEqual(given, expected) ? id : null
}

export function readSession(cookies) {
  const raw = readCookie(cookies, COOKIE)
  const [body, sig] = (raw || '').split('.')
  if (!body || !sig) return null
  const expected = mac('session', body)
  const given = Buffer.from(sig, 'base64url')
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null
  try {
    const s = JSON.parse(Buffer.from(body, 'base64url').toString())
    return isLive(s) ? s : null
  } catch {
    return null
  }
}

export const isLive = s =>
  !!s && (s.exp === 0 ? LIFETIME[s.role] === null : s.exp > Date.now()) && !Object.hasOwn(revoked, s.sid) && roles.some(r => r.role === s.role && r.version === s.v)

export const revoke = s => { if (s) revoked[s.sid] = s.exp || s.v }

export const cookieHeader = (token, maxAgeMs, secure, name = COOKIE) =>
  `${name}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(maxAgeMs / 1000)}${secure ? '; Secure' : ''}`

// Tracking codes are unguessable but derived rather than stored, so the
// database schema does not change and codes survive a restart.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // 32 characters, no 0 O 1 I
const codes = new WeakMap()
export function trackCode(ticket) {
  const known = codes.get(ticket)
  if (known) return known
  const d = mac('track', `${ticket.number}:${ticket.createdAt}`)
  let out = ''
  for (let i = 0; i < 8; i++) out += ALPHABET[d[i] & 31]
  codes.set(ticket, out)
  return out
}
export const normalizeCode = c => String(c ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
