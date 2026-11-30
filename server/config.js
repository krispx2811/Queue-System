// Central configuration. Everything secret comes from the environment; nothing
// secret lives in the source code or in the browser bundle.
import 'dotenv/config'
import { randomBytes } from 'crypto'

const env = process.env
if (!env.TZ) delete env.TZ // an empty value would silently mean UTC
export const IS_PROD = env.NODE_ENV === 'production'
const MIN_PASSWORD = 10

const problems = []

function secret(name) {
  const v = env[name]
  if (v && v.length >= 32) return v
  if (IS_PROD) {
    problems.push(`${name} must be set to at least 32 random characters`)
    return ''
  }
  console.warn(`⚠ ${name} not set — using a temporary one (sign-ins and tracking codes reset on restart)`)
  return randomBytes(32).toString('hex')
}

// Each role accepts <ROLE>_PASSWORD_HASH (from `npm run hash-password`) or
// <ROLE>_PASSWORD. The hash wins if both are present.
function credential(role, { required }) {
  const hash = env[`${role}_PASSWORD_HASH`]
  if (hash) {
    if (!/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/.test(hash)) {
      problems.push(`${role}_PASSWORD_HASH is not a valid hash — run: npm run hash-password`)
    }
    return { hash }
  }
  const password = env[`${role}_PASSWORD`]
  if (password) {
    if (password.length < MIN_PASSWORD) problems.push(`${role}_PASSWORD must be at least ${MIN_PASSWORD} characters`)
    return { password }
  }
  if (!required) return null
  if (IS_PROD) {
    problems.push(`${role}_PASSWORD (or ${role}_PASSWORD_HASH) is required`)
    return null
  }
  const generated = randomBytes(9).toString('base64url')
  console.warn(`⚠ ${role}_PASSWORD not set — temporary password for this run: ${generated}`)
  return { password: generated }
}

const int = (name, fallback) => {
  const n = parseInt(env[name], 10)
  return Number.isFinite(n) && n >= 0 ? n : fallback
}

export const config = {
  port: int('PORT', 3210),
  sessionSecret: secret('SESSION_SECRET'),
  credentials: {
    admin: credential('ADMIN', { required: true }),
    operator: credential('OPERATOR', { required: true }),
    screen: credential('SCREEN', { required: false }),
    kiosk: credential('KIOSK', { required: false }),
  },
  allowedOrigins: (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean),
  // Header holding the real client IP. Set this only when a trusted proxy
  // always overwrites it (Render: cf-connecting-ip); otherwise clients could
  // forge it to dodge rate limits.
  // On Render every request comes through Cloudflare, so use its header there.
  // Without it all visitors share one address, and one person's mistakes would
  // rate-limit everybody.
  clientIpHeader: (env.CLIENT_IP_HEADER || (env.RENDER ? 'cf-connecting-ip' : '')).toLowerCase(),
  forceSecureCookie: !!env.RENDER || env.COOKIE_SECURE === 'true',
  geminiKey: env.GEMINI_API_KEY || '',
  geminiModel: /^[\w.-]+$/.test(env.GEMINI_TTS_MODEL || '') ? env.GEMINI_TTS_MODEL : 'gemini-3.8-flash-lite-tts',
  ttsDailyRequests: int('TTS_DAILY_REQUEST_LIMIT', 1000),
  ttsPrepareDelay: int('TTS_PREPARE_DELAY_MS', 8000),
  kioskRequiresLogin: env.KIOSK_REQUIRE_LOGIN === 'true',
  licensePublicKey: env.LICENSE_PUBLIC_KEY || '',
  externalUrl: env.RENDER_EXTERNAL_URL || '',
}

const plain = Object.entries(config.credentials).filter(([, c]) => c?.password)
for (const [i, [role, c]] of plain.entries()) {
  const twin = plain.slice(i + 1).find(([, d]) => d.password === c.password)
  if (twin) problems.push(`${role.toUpperCase()}_PASSWORD and ${twin[0].toUpperCase()}_PASSWORD must be different`)
}
if (!!env.SUPABASE_URL !== !!env.SUPABASE_SERVICE_KEY) {
  problems.push('set both SUPABASE_URL and SUPABASE_SERVICE_KEY, or neither')
}

if (problems.length) {
  console.error('✗ Refusing to start — fix these environment variables (see .env.example):')
  for (const p of problems) console.error('  - ' + p)
  process.exit(1)
}
