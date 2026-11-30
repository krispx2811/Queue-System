import express from 'express'
import { createServer } from 'http'
import { randomBytes } from 'crypto'
import { Server } from 'socket.io'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import { existsSync } from 'fs'
import { config } from './config.js'
import {
  COOKIE, RANK, cookieAge, checkPassword, createSession, readSession, isLive, revoke, trackRevocations, cookieHeader,
  DEVICE_COOKIE, newDevice, readDevice, readCookie, trackCode, normalizeCode,
} from './auth.js'
import { validateLicense } from './license.js'
import { RateLimiter, ipKey } from './limits.js'
import { Invalid, str, int, opt, arr, obj, oneOf, color, httpUrl, parseSettings } from './validate.js'
import { isSafeWebhookUrl, fireWebhooks } from './webhooks.js'
import { speak, voiceUsage, prepareTicket, prepareRooms, setLibrary, TtsError } from './tts.js'
import { loadStore, saveStore, claimOwnership, keepAlive, voiceLibrary } from './persistence.js'
import {
  takeTicket, callNext, recallTicket, skipTicket, completeTicket,
  transferTicket, transferToRoom, addNote, holdTicket, unholdTicket, advanceTicket, deleteCounter,
  resetQueue, dailyResetDue, getAnalytics, getAdvancedAnalytics, getMonthlyAnalytics, getTicketPosition,
  findBestCounter, checkIdleCounters, getCategoryWaitTimes,
  addAudit, clockIn, clockOut,
} from './store.js'

let state
try {
  state = await loadStore()
} catch (e) {
  console.error('✗ ' + e.message)
  process.exit(1)
}

trackRevocations(state.revoked)
setLibrary(voiceLibrary)

// ===== Who is calling =====

function clientIp(req) {
  const fromProxy = config.clientIpHeader && req.headers[config.clientIpHeader]
  return ipKey((fromProxy ? String(fromProxy).split(',')[0].trim() : req.socket.remoteAddress) || 'unknown')
}

// Browsers always send Origin on cross-site requests. Requests without one are
// not from a web page and carry no visitor's cookie.
function originAllowed(req) {
  const origin = req.headers.origin
  if (!origin) return true
  if (config.allowedOrigins.includes(origin)) return true
  try { return new URL(origin).host === req.headers.host } catch { return false }
}

const isHttps = req => config.forceSecureCookie || req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https'

const limits = {
  login: new RateLimiter(10, 15 * 60_000), // failed attempts per address, or per known device
  // Visitors who are not signed in share these; signed-in devices have their own.
  ticketIp: new RateLimiter(30, 60_000),
  ticketAll: new RateLimiter(120, 60_000),
  ticketDevice: new RateLimiter(60, 60_000),
  waits: new RateLimiter(600, 60_000),
  track: new RateLimiter(600, 60_000), // per IP; many patients share clinic wifi
  tts: new RateLimiter(120, 60_000),
  license: new RateLimiter(10, 15 * 60_000),
}
// Space is kept free for signed-in kiosks even if strangers fill the queue.
const MAX_WAITING_ANONYMOUS = 500
const MAX_WAITING = 1500
// Connection limits apply only to visitors who are not signed in.
const MAX_ANONYMOUS = 2000
const MAX_ANONYMOUS_PER_IP = 200
// Password checks are slow on purpose; limit how many run at once.
const checking = { known: 0, unknown: 0 }
const MAX_CHECKING = { known: 4, unknown: 2 }

let stopping = false

// ===== What each role may see =====

const isLicensed = () => validateLicense(state.license, config.licensePublicKey)

const pick = (o, keys) => Object.fromEntries(keys.map(k => [k, o[k]]))
const PUBLIC_SETTINGS = [
  'languages', 'uiLang', 'theme', 'accentColor', 'logoUrl', 'backgroundTheme', 'customCSS', 'soundTheme', 'volume',
]
const TICKET_FIELDS = [
  'number', 'displayNumber', 'categoryId', 'currentStage', 'status', 'counterId', 'createdAt', 'calledAt', 'completedAt',
  'notes',
]
const STAFF_TICKET_FIELDS = [...TICKET_FIELDS, 'forcedCounterId', 'heldAt', 'heldByCounterId', 'stageHistory', 'transferHistory']

function viewFor(role) {
  const count = status => state.tickets.filter(t => t.status === status).length
  const view = {
    role,
    licensed: isLicensed(),
    kioskRequiresLogin: config.kioskRequiresLogin,
    // Visitors without a sign-in (kiosk, tracking page) get totals, never tickets.
    counts: { waiting: count('waiting'), serving: count('serving'), served: count('served') },
    counters: state.counters.map(c => pick(c, ['id', 'name', 'status'])),
    categories: state.categories,
    tickets: [],
    announcements: [],
    branches: state.branches,
    activeBranch: state.activeBranch,
    settings: pick(state.settings, PUBLIC_SETTINGS),
  }
  if (RANK[role] < RANK.screen) return view // a kiosk gets no names or tickets either

  Object.assign(view, {
    settings: { ...state.settings, hasNaturalVoice: !!config.geminiKey }, // the key itself is never sent to anyone
    counters: state.counters,
    nextTicketNumber: state.nextTicketNumber,
    announcements: state.announcements,
    tickets: state.tickets.map(t => pick(t, role === 'screen' ? TICKET_FIELDS : STAFF_TICKET_FIELDS)),
  })
  if (role === 'admin') {
    Object.assign(view, {
      auditLog: state.auditLog.slice(0, 100),
      shifts: state.shifts.slice(-50),
      webhooks: state.webhooks,
      voiceUsage: voiceUsage(state),
      devices: { screen: io.sockets.adapter.rooms.get('screen')?.size || 0, kiosk: io.sockets.adapter.rooms.get('kiosk')?.size || 0 },
    })
  }
  return view
}

const ROOMS = ['public', 'kiosk', 'screen', 'operator', 'admin']

// Things any visitor can ask for are worked out once and reused until the
// queue changes, so asking often cannot slow the server down.
const cached = new Map()
function reuse(key, make) {
  const hit = cached.get(key)
  if (hit && Date.now() - hit.at < 5000) return hit.value
  const value = make()
  cached.set(key, { value, at: Date.now() })
  return value
}

function broadcast() {
  cached.clear()
  for (const role of ROOMS) {
    if (io.sockets.adapter.rooms.has(role)) io.to(role).emit('state:sync', viewFor(role))
  }
  saveStore(state)
}

function announce(payload) {
  io.to(['screen', 'operator', 'admin']).emit('ticket:announced', { ...payload, at: Date.now() })
}

// ===== Tickets and tracking =====

// Shared by the kiosk and the REST API so neither can bypass the limits.
function issueTicket(categoryId, ip, session, source) {
  if (!state.categories.some(c => c.id === categoryId)) throw new Invalid('unknown category')
  const waiting = state.tickets.filter(t => t.status === 'waiting').length
  if (session) {
    if (waiting >= MAX_WAITING) throw new Invalid('queue is full')
    if (!limits.ticketDevice.take(session.sid)) throw new Invalid('rate limited')
  } else {
    if (waiting >= MAX_WAITING_ANONYMOUS) throw new Invalid('queue is full')
    if (limits.ticketIp.blocked(ip) || limits.ticketAll.blocked('all')) throw new Invalid('rate limited')
    limits.ticketIp.take(ip)
    limits.ticketAll.take('all')
  }

  const ticket = takeTicket(state, categoryId)
  addAudit(state, 'ticket:take', source, `#${ticket.number} [${categoryId}]`)
  fireWebhooks(state, 'ticket:take', ticket)
  prepareTicket(state, ticket)

  if (state.settings.smartRouting) {
    const firstStage = state.categories.find(c => c.id === categoryId).stages[0]?.id
    const best = findBestCounter(state, categoryId, firstStage)
    if (best && !best.currentTicket) {
      Object.assign(ticket, { status: 'serving', counterId: best.id, calledAt: Date.now() })
      best.currentTicket = ticket.number
      best.lastActiveAt = Date.now()
      announce({ ticketNumber: ticket.number, counterId: best.id, action: 'next', counterName: best.name, categoryId })
      fireWebhooks(state, 'ticket:called', { ticket, counter: best.name })
    }
  }
  broadcast()
  return {
    ...pick(ticket, ['number', 'displayNumber', 'categoryId', 'status', 'createdAt']),
    trackCode: trackCode(ticket),
    ...getTicketPosition(state, ticket),
  }
}

function lookupByCode(rawCode) {
  const code = normalizeCode(rawCode)
  if (code.length !== 8) return null
  const ticket = state.tickets.find(t => trackCode(t) === code)
  if (!ticket) return null
  return {
    ticket: pick(ticket, ['number', 'displayNumber', 'categoryId', 'currentStage', 'status']),
    counterName: ticket.status === 'serving' ? state.counters.find(c => c.id === ticket.counterId)?.name || '' : '',
    ...getTicketPosition(state, ticket),
  }
}

// ===== HTTP =====

const app = express()
app.disable('x-powered-by')

app.use((req, res, next) => {
  const host = /^[\w.:[\]-]+$/.test(req.headers.host || '') ? req.headers.host : ''
  res.set({
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", // React inline styles + admin custom CSS
      "font-src 'self' data: https://fonts.gstatic.com",
      "img-src 'self' data: https: http:", // logo and slides are admin-chosen addresses
      "media-src 'self' data: blob: https: http:",
      `connect-src 'self' ${host ? `ws://${host} wss://${host} ` : ''}https://api.open-meteo.com`,
      "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
    ].join('; '),
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer', // tracking codes are part of the URL
    'Permissions-Policy': 'geolocation=(self), camera=(), microphone=()',
  })
  if (isHttps(req)) res.set('Strict-Transport-Security', 'max-age=31536000')
  next()
})

app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store')
  if (!originAllowed(req)) return res.status(403).json({ error: 'origin not allowed' })
  req.session = readSession(req.headers.cookie)
  next()
}, express.json({ limit: '16kb' }))

const need = role => (req, res, next) => {
  if (RANK[req.session?.role || 'public'] >= RANK[role]) return next()
  res.status(req.session ? 403 : 401).json({ error: req.session ? 'not allowed' : 'sign in required' })
}

function closeSessionSockets(sid) {
  for (const s of io.sockets.sockets.values()) {
    if (s.data.session?.sid === sid) s.conn.close() // the browser reconnects with its new cookie
  }
}

app.post('/api/login', async (req, res) => {
  const ip = clientIp(req)
  const password = req.body?.password
  if (typeof password !== 'string' || !password || password.length > 200) return res.status(400).json({ error: 'password required' })

  const device = readDevice(req.headers.cookie)
  const bucket = device ? `device:${device}` : `ip:${ip}`
  const kind = device ? 'known' : 'unknown'
  if (checking[kind] >= MAX_CHECKING[kind]) return res.status(503).json({ error: 'Busy. Try again in a moment.' })
  // Count first, so parallel guesses cannot slip past the limit.
  if (!limits.login.take(bucket)) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' })
  checking[kind]++
  let role
  try { role = await checkPassword(password) } finally { checking[kind]-- }
  if (!role) {
    addAudit(state, 'login:failed', '', ip)
    saveStore(state)
    return res.status(401).json({ error: 'Wrong password' })
  }
  // Give back only this attempt: knowing one password must not reset the count
  // for guessing another.
  limits.login.refund(bucket)

  const secure = isHttps(req)
  // Signing in again with the same role keeps the same session.
  const same = req.session?.role === role && req.session.exp === 0
  const token = same ? readCookie(req.headers.cookie, COOKIE) : createSession(role).token
  if (!same) revoke(req.session)
  addAudit(state, 'login', role, ip)
  const cookies = [cookieHeader(token, cookieAge(role), secure)]
  if (!device) cookies.push(cookieHeader(newDevice(), cookieAge('screen'), secure, DEVICE_COOKIE))
  res.set('Set-Cookie', cookies)
  if (req.session && !same) {
    await saveStore(state, { force: true })
    closeSessionSockets(req.session.sid)
  } else {
    saveStore(state)
  }
  res.json({ role })
})

app.post('/api/logout', async (req, res) => {
  if (req.session) {
    revoke(req.session)
    addAudit(state, 'logout', req.session.role)
    closeSessionSockets(req.session.sid)
    await saveStore(state, { force: true }) // signing out must survive a crash
  }
  res.set('Set-Cookie', cookieHeader('', 0, isHttps(req)))
  res.json({ ok: true })
})

// Screens call this on load and once a day so the browser never drops their
// cookie. It re-sends the same session; staff sessions are not extended.
app.post('/api/session/renew', need('kiosk'), (req, res) => {
  if (req.session.exp === 0) {
    res.set('Set-Cookie', cookieHeader(readCookie(req.headers.cookie, COOKIE), cookieAge(req.session.role), isHttps(req)))
  }
  res.json({ ok: true })
})

// Health check: no names, no tickets.
app.get('/api/status', (_, res) => {
  if (stopping) return res.status(503).json({ ok: false })
  res.json({ ok: true, ...reuse('view:public', () => viewFor('public')).counts })
})

app.get('/api/tickets', need('operator'), (_, res) => res.json(viewFor('operator').tickets))

app.get('/api/ticket/:code', (req, res) => {
  if (!limits.track.take(clientIp(req))) return res.status(429).json({ error: 'rate limited' })
  const found = lookupByCode(req.params.code)
  if (!found) return res.status(404).json({ error: 'Not found' })
  res.json(found)
})

app.post('/api/ticket', (req, res) => {
  if (config.kioskRequiresLogin && !req.session) return res.status(401).json({ error: 'sign in required' })
  const { categoryId } = obj({ categoryId: str({ min: 1, max: 200 }) })(req.body)
  res.json(issueTicket(categoryId, clientIp(req), req.session, 'api'))
})

app.get('/api/analytics', need('admin'), (_, res) => {
  res.json({ ...getAnalytics(state), ...getAdvancedAnalytics(state), ...getMonthlyAnalytics(state) })
})

app.get('/api/audit', need('admin'), (_, res) => res.json(state.auditLog.slice(0, 200)))

app.post('/api/tts', need('screen'), async (req, res) => {
  if (!limits.tts.take(req.session.sid)) return res.status(429).json({ error: 'rate limited' })
  try {
    const audio = await speak(state, req.body?.texts, req.body?.lang)
    saveStore(state) // remembers today's recordings
    res.set('Content-Type', 'audio/wav').send(audio)
  } catch (e) {
    if (e instanceof TtsError) return res.status(e.status).json({ error: e.message })
    console.error('TTS error:', e.message)
    io.to('admin').emit('state:sync', viewFor('admin'))
    res.status(502).json({ error: 'voice service failed' })
  }
})

app.use('/api', (_, res) => res.status(404).json({ error: 'Not found' }))

const distPath = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')
if (existsSync(distPath)) {
  app.use(express.static(distPath))
  app.get(/^\/(?!api|socket\.io).*/, (_, res) => res.sendFile(join(distPath, 'index.html')))
  console.log('✓ Serving frontend from dist/')
}

// Errors never reveal internals. Express needs all four arguments here.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof Invalid) return res.status(err.message === 'rate limited' ? 429 : 400).json({ error: err.message })
  const status = err.status >= 400 && err.status < 500 ? err.status : 500
  if (status === 500) console.error('Request error:', err)
  res.status(status).json({ error: status === 500 ? 'server error' : 'bad request' })
})

// ===== Socket.IO =====

const http = createServer(app)
// Connections are counted from the moment the transport opens until it closes,
// whatever the client does in between.
const anonymousPerIp = new Map()
let anonymous = 0

const io = new Server(http, {
  maxHttpBufferSize: 100_000,
  allowRequest: (req, cb) => {
    if (stopping || !originAllowed(req)) return cb('not allowed', false)
    req.queueIp = clientIp(req)
    req.queueSession = readSession(req.headers.cookie)
    const full = anonymous >= MAX_ANONYMOUS || (anonymousPerIp.get(req.queueIp) || 0) >= MAX_ANONYMOUS_PER_IP
    if (!req.queueSession && full) return cb('too many connections', false)
    cb(null, true)
  },
})

io.engine.on('connection', conn => {
  const { queueIp: ip, queueSession: session } = conn.request
  if (session) return
  anonymous++
  anonymousPerIp.set(ip, (anonymousPerIp.get(ip) || 0) + 1)
  conn.once('close', () => {
    anonymous--
    const n = anonymousPerIp.get(ip) - 1
    if (n > 0) anonymousPerIp.set(ip, n)
    else anonymousPerIp.delete(ip)
  })
})

const ID = str({ min: 1, max: 200 })
const NAME = str({ min: 1, max: 80 })
const OPT_NAME = opt(str({ max: 80 }))
const COUNTER = int({ min: 1 })
const TICKET = int({ min: 1 })
const STAGES = arr(obj({ id: ID, name: NAME, nameAr: OPT_NAME, nameUr: OPT_NAME, nameFr: OPT_NAME }), { max: 30 })

const newId = name => {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)
  return `${slug || 'item'}-${randomBytes(5).toString('hex')}`
}
const counterName = id => state.counters.find(c => c.id === id)?.name || ''

io.use((socket, next) => {
  const { queueIp, queueSession } = socket.request
  socket.data.ip = queueIp
  socket.data.session = queueSession
  next()
})

io.on('connection', socket => {
  const { ip, session } = socket.data
  // Leaving the namespace ends the connection, so it cannot be kept idle.
  socket.on('disconnect', () => socket.conn.close())

  const role = session?.role || 'public'
  const who = role === 'public' ? '' : role
  socket.join(role)
  if (role === 'screen' || role === 'kiosk') {
    const tellAdmins = () => io.to('admin').emit('state:sync', viewFor('admin'))
    setImmediate(tellAdmins)
    socket.on('disconnect', () => setImmediate(tellAdmins))
  }
  socket.emit('state:sync', RANK[role] < RANK.screen ? reuse(`view:${role}`, () => viewFor(role)) : viewFor(role))

  const budget = new RateLimiterLite(role === 'public' ? 60 : 300, 10_000)

  // The single entry point for every event: rate limit, permission check,
  // input validation and error handling all happen here, so a handler cannot
  // forget them and a bad message cannot crash the server.
  function on(event, minRole, shape, handler) {
    const parse = obj(shape)
    socket.on(event, async (...args) => {
      const last = args.at(-1)
      const reply = typeof last === 'function' ? last : () => {}
      try {
        if (stopping) return reply({ error: 'Server is restarting.' })
        if (!budget.take()) return reply({ error: 'Too many requests, slow down.' })
        if (session && !isLive(session)) { socket.conn.close(); return }
        if (RANK[role] < RANK[minRole]) return reply({ error: 'Not allowed. Please sign in.' })
        const raw = args[0] && typeof args[0] === 'object' ? args[0] : {}
        reply(await handler(parse(raw), raw))
      } catch (e) {
        if (e instanceof Invalid) return reply({ error: e.message })
        console.error(`Error in ${event}:`, e)
        reply({ error: 'server error' })
      }
    })
  }

  // ---- License ----
  // A valid signature is its own proof, so no sign-in is needed to activate.
  on('license:activate', 'public', { key: str({ min: 1, max: 2000 }) }, ({ key }) => {
    if (!limits.license.take(ip)) return false
    if (!config.licensePublicKey || !validateLicense(key, config.licensePublicKey)) return false
    state.license = key
    addAudit(state, 'license:activated', who)
    broadcast()
    return true
  })

  on('license:deactivate', 'admin', {}, () => {
    state.license = ''
    addAudit(state, 'license:deactivated', who)
    broadcast()
    return { ok: true }
  })

  // ---- Public: kiosk and tracking ----
  on('ticket:take', config.kioskRequiresLogin ? 'kiosk' : 'public', { categoryId: ID }, ({ categoryId }) =>
    issueTicket(categoryId, ip, session, 'kiosk'))

  on('track:lookup', 'public', { code: str({ max: 40 }) }, ({ code }) => {
    if (!limits.track.take(ip)) throw new Invalid('rate limited')
    return lookupByCode(code)
  })

  on('kiosk:categoryWaits', 'public', {}, () => {
    if (!session && !limits.waits.take(ip)) throw new Invalid('rate limited')
    return reuse('waits', () => getCategoryWaitTimes(state))
  })

  // ---- Ticket ops ----
  const callAnnounce = (ticket, counterId, action) => announce({
    ticketNumber: ticket.number, counterId, action, counterName: counterName(counterId), categoryId: ticket.categoryId,
  })

  on('ticket:call', 'operator', { counterId: COUNTER, ticketNumber: opt(TICKET) }, ({ counterId, ticketNumber }) => {
    // ticketNumber is optional — when present the operator picked a specific
    // waiting patient (e.g. an eye-drops patient at OPD), so call that one.
    // Otherwise fall back to "next waiting ticket for this counter's stages".
    const ticket = callNext(state, counterId, ticketNumber ?? null)
    if (ticket) {
      addAudit(state, 'ticket:call', counterName(counterId), `#${ticket.number}`)
      callAnnounce(ticket, counterId, 'next')
      fireWebhooks(state, 'ticket:called', { ticket, counter: counterName(counterId) })
    }
    broadcast()
    return ticket
  })

  on('ticket:recall', 'operator', { counterId: COUNTER }, ({ counterId }) => {
    const ticket = recallTicket(state, counterId)
    if (ticket) {
      addAudit(state, 'ticket:recall', counterName(counterId), `#${ticket.number}`)
      callAnnounce(ticket, counterId, 'recall')
      saveStore(state)
    }
    return ticket
  })

  on('ticket:skip', 'operator', { counterId: COUNTER }, ({ counterId }) => {
    const ticket = skipTicket(state, counterId)
    if (ticket) addAudit(state, 'ticket:skip', counterName(counterId), `#${ticket.number}`)
    fireWebhooks(state, 'ticket:skipped', ticket)
    broadcast()
    return ticket
  })

  on('ticket:complete', 'operator', { counterId: COUNTER }, ({ counterId }) => {
    const ticket = completeTicket(state, counterId)
    const counter = state.counters.find(c => c.id === counterId)
    if (counter) counter.lastActiveAt = Date.now()
    if (ticket) addAudit(state, 'ticket:complete', counter?.name || '', `#${ticket.number}`)
    fireWebhooks(state, 'ticket:completed', ticket)
    broadcast()
    return ticket
  })

  on('ticket:advance', 'operator', { counterId: COUNTER, targetStageId: opt(ID) }, ({ counterId, targetStageId }) => {
    const result = advanceTicket(state, counterId, targetStageId)
    if (result) {
      const action = result.finished ? 'complete' : `advance → ${result.nextStage?.name}`
      addAudit(state, `ticket:${action}`, counterName(counterId), `#${result.ticket.number}`)
      fireWebhooks(state, result.finished ? 'ticket:completed' : 'ticket:advanced', result)
      // Intentionally no ticket:announced here. Send To just moves the patient
      // into the next stage's waiting queue — they aren't actually being called
      // anywhere yet. The voice fires when the destination counter clicks
      // Call Next, matching what the Display shows ("WAIT" until called).
    }
    broadcast()
    return result
  })

  on('ticket:hold', 'operator', { counterId: COUNTER }, ({ counterId }) => {
    const ticket = holdTicket(state, counterId)
    if (ticket) addAudit(state, 'ticket:hold', counterName(counterId), `#${ticket.number}`)
    broadcast()
    return ticket
  })

  on('ticket:unhold', 'operator', { ticketNumber: TICKET, counterId: COUNTER }, ({ ticketNumber, counterId }) => {
    const ticket = unholdTicket(state, ticketNumber, counterId)
    if (ticket) {
      addAudit(state, 'ticket:unhold', counterName(counterId), `#${ticket.number}`)
      callAnnounce(ticket, counterId, 'next')
    }
    broadcast()
    return ticket
  })

  on('ticket:restore', 'operator', { ticketNumber: TICKET }, ({ ticketNumber }) => {
    // Pull a served (or skipped) ticket back into the waiting queue at its
    // current stage. Used when the operator accidentally completed a patient
    // or needs to call them back from history.
    const ticket = state.tickets.find(t => t.number === ticketNumber)
    if (!ticket) throw new Invalid('ticket not found')
    if (ticket.status === 'serving' || ticket.status === 'waiting') return ticket
    Object.assign(ticket, { status: 'waiting', completedAt: null, counterId: null, calledAt: null, heldAt: null, heldByCounterId: null })
    addAudit(state, 'ticket:restore', who, `#${ticket.number}`)
    broadcast()
    return ticket
  })

  on('ticket:transferToRoom', 'operator', { ticketNumber: TICKET, toCounterId: COUNTER, fromCounterId: opt(COUNTER) },
    ({ ticketNumber, toCounterId, fromCounterId }) => {
      const ticket = transferToRoom(state, ticketNumber, toCounterId)
      if (ticket) addAudit(state, 'ticket:transferToRoom', counterName(fromCounterId), `#${ticketNumber} → ${counterName(toCounterId)}`)
      broadcast()
      return ticket
    })

  on('ticket:transfer', 'operator', { ticketNumber: TICKET, toCategoryId: opt(ID), toCounterId: opt(COUNTER) },
    ({ ticketNumber, toCategoryId, toCounterId }) => {
      if (toCategoryId && !state.categories.some(c => c.id === toCategoryId)) throw new Invalid('unknown category')
      const ticket = transferTicket(state, ticketNumber, toCategoryId, toCounterId)
      if (ticket) addAudit(state, 'ticket:transfer', who, `#${ticketNumber} → ${toCategoryId || counterName(toCounterId)}`)
      broadcast()
      return ticket
    })

  on('ticket:note', 'operator', { ticketNumber: TICKET, note: str({ max: 200 }) }, ({ ticketNumber, note }) => {
    if (!addNote(state, ticketNumber, note)) throw new Invalid('ticket not found')
    broadcast()
    return { ok: true }
  })

  // ---- Counter ops ----
  const findCounter = id => {
    const counter = state.counters.find(c => c.id === id)
    if (!counter) throw new Invalid('counter not found')
    return counter
  }

  on('counter:register', 'operator', { counterId: COUNTER, operatorName: NAME }, ({ counterId, operatorName }) => {
    const counter = findCounter(counterId)
    counter.operatorName = operatorName
    counter.lastActiveAt = Date.now()
    addAudit(state, 'counter:join', operatorName, counter.name)
    clockIn(state, operatorName, counterId)
    broadcast()
    return { ok: true }
  })

  on('counter:toggle', 'operator', { counterId: COUNTER }, ({ counterId }) => {
    const counter = findCounter(counterId)
    counter.status = counter.status === 'open' ? 'closed' : 'open'
    counter.lastActiveAt = Date.now()
    addAudit(state, `counter:${counter.status}`, counter.operatorName || '', counter.name)
    broadcast()
    return { ok: true }
  })

  on('counter:leave', 'operator', { counterId: COUNTER }, ({ counterId }) => {
    const counter = findCounter(counterId)
    if (counter.operatorName) {
      clockOut(state, counter.operatorName)
      addAudit(state, 'counter:leave', counter.operatorName, counter.name)
    }
    counter.operatorName = ''
    broadcast()
    return { ok: true }
  })

  on('counter:update', 'admin', { counterId: COUNTER, name: opt(NAME), categoryIds: opt(arr(ID)), stageIds: opt(arr(str({ min: 1, max: 80, pattern: /^[^,]+$/ }))) },
    ({ counterId, name, categoryIds, stageIds }) => {
      const counter = findCounter(counterId)
      if (name !== undefined) {
        addAudit(state, 'counter:rename', who, `${counter.name} → ${name}`)
        counter.name = name
      }
      if (categoryIds !== undefined) counter.categoryIds = categoryIds
      if (stageIds !== undefined) counter.stageIds = stageIds
      broadcast()
      return { ok: true }
    })

  on('counter:add', 'admin', {}, () => {
    if (state.counters.length >= 200) throw new Invalid('too many counters')
    const id = Math.max(0, ...state.counters.map(c => c.id)) + 1
    const counter = { id, name: `Counter ${id}`, operatorName: '', currentTicket: null, status: 'open', categoryIds: [], stageIds: [], lastActiveAt: 0 }
    state.counters.push(counter)
    addAudit(state, 'counter:add', who, counter.name)
    broadcast()
    return counter
  })

  on('counter:delete', 'admin', { counterId: COUNTER }, ({ counterId }) => {
    findCounter(counterId)
    const counter = deleteCounter(state, counterId)
    if (!counter) throw new Invalid('the last counter cannot be deleted')
    addAudit(state, 'counter:delete', who, counter.name)
    broadcast()
    return { ok: true }
  })

  // ---- Admin ops ----
  on('admin:reset', 'admin', {}, async () => {
    resetQueue(state)
    addAudit(state, 'admin:reset', who, 'Queue reset')
    broadcast()
    return { ok: await saveStore(state, { force: true }) }
  })

  on('admin:announcement', 'admin', { text: str({ min: 1, max: 500 }), action: oneOf('add', 'remove') }, ({ text, action }) => {
    if (action === 'add' && !state.announcements.includes(text)) {
      if (state.announcements.length >= 50) throw new Invalid('too many announcements')
      state.announcements.push(text)
    } else if (action === 'remove') {
      state.announcements = state.announcements.filter(a => a !== text)
    }
    addAudit(state, `announcement:${action}`, who, text)
    broadcast()
    return { ok: true }
  })

  on('admin:analytics', 'admin', {}, () => getAnalytics(state))
  on('admin:advancedAnalytics', 'admin', {}, () => getAdvancedAnalytics(state))
  on('admin:monthlyAnalytics', 'admin', {}, () => getMonthlyAnalytics(state))
  on('admin:export', 'admin', {}, () => {
    addAudit(state, 'admin:export', who)
    saveStore(state)
    return viewFor('admin').tickets
  })
  on('admin:auditLog', 'admin', {}, () => state.auditLog.slice(0, 200))
  on('admin:shifts', 'admin', {}, () => state.shifts.slice(-100))

  // ---- Settings ----
  on('settings:update', 'admin', {}, async (_, raw) => {
    const settings = parseSettings(raw)
    Object.assign(state.settings, settings)
    addAudit(state, 'settings:update', who, Object.keys(settings).join(', '))
    broadcast()
    return { saved: await saveStore(state, { force: true }) }
  })

  // ---- Category management ----
  on('category:add', 'admin', {
    name: NAME, nameAr: OPT_NAME, nameUr: OPT_NAME, nameFr: OPT_NAME, color, prefix: opt(str({ max: 3 })), stages: opt(STAGES),
  }, ({ name, nameAr, nameUr, nameFr, color: c, prefix, stages }) => {
    if (state.categories.length >= 100) throw new Invalid('too many categories')
    const cat = {
      id: newId(name), name, nameAr: nameAr || '', nameUr: nameUr || '', nameFr: nameFr || '',
      color: c, prefix: prefix || name.charAt(0).toUpperCase(), stages: stages || [],
    }
    state.categories.push(cat)
    addAudit(state, 'category:add', who, name)
    broadcast()
    return cat
  })

  on('category:update', 'admin', {
    id: ID, name: opt(NAME), nameAr: OPT_NAME, nameUr: OPT_NAME, nameFr: OPT_NAME, color: opt(color), prefix: opt(str({ max: 3 })), stages: opt(STAGES),
  }, ({ id, ...changes }) => {
    const cat = state.categories.find(c => c.id === id)
    if (!cat) throw new Invalid('category not found')
    Object.assign(cat, changes) // only validated, listed fields get here
    broadcast()
    return { ok: true }
  })

  on('category:remove', 'admin', { id: ID }, ({ id }) => {
    const cat = state.categories.find(c => c.id === id)
    if (!cat) throw new Invalid('category not found')
    if (state.categories.length <= 1) throw new Invalid('the last category cannot be deleted')
    if (state.tickets.some(t => t.categoryId === id && ['waiting', 'serving', 'held'].includes(t.status))) {
      throw new Invalid('patients are still in this category')
    }
    state.categories = state.categories.filter(c => c.id !== id)
    for (const c of state.counters) c.categoryIds = c.categoryIds.filter(x => x !== id)
    addAudit(state, 'category:remove', who, cat.name)
    broadcast()
    return { ok: true }
  })

  // ---- Branches ----
  on('branch:add', 'admin', { name: NAME, nameAr: OPT_NAME }, ({ name, nameAr }) => {
    if (state.branches.length >= 100) throw new Invalid('too many branches')
    const branch = { id: newId(name), name, nameAr: nameAr || '' }
    state.branches.push(branch)
    addAudit(state, 'branch:add', who, name)
    broadcast()
    return branch
  })

  on('branch:switch', 'admin', { branchId: ID }, ({ branchId }) => {
    if (!state.branches.some(b => b.id === branchId)) throw new Invalid('branch not found')
    state.activeBranch = branchId
    addAudit(state, 'branch:switch', who, branchId)
    broadcast()
    return { ok: true }
  })

  on('branch:remove', 'admin', { branchId: ID }, ({ branchId }) => {
    if (state.branches.length <= 1) throw new Invalid('the last branch cannot be deleted')
    state.branches = state.branches.filter(b => b.id !== branchId)
    if (state.activeBranch === branchId) state.activeBranch = state.branches[0].id
    addAudit(state, 'branch:remove', who, branchId)
    broadcast()
    return { ok: true }
  })

  // ---- Webhooks ----
  on('webhook:add', 'admin', { url: httpUrl(), events: opt(arr(str({ min: 1, max: 40 }), { max: 20 })) }, ({ url, events }) => {
    if (!isSafeWebhookUrl(url)) throw new Invalid('Webhook must be a public https:// address')
    if (state.webhooks.length >= 20) throw new Invalid('too many webhooks')
    const wh = { id: randomBytes(8).toString('hex'), url, events: events?.length ? events : ['*'] }
    state.webhooks.push(wh)
    addAudit(state, 'webhook:add', who, new URL(url).host)
    broadcast()
    return wh
  })

  on('webhook:remove', 'admin', { id: ID }, ({ id }) => {
    state.webhooks = state.webhooks.filter(w => w.id !== id)
    addAudit(state, 'webhook:remove', who, id)
    broadcast()
    return { ok: true }
  })

  on('webhook:list', 'admin', {}, () => state.webhooks)
})

// Fixed-window counter for one socket.
function RateLimiterLite(max, windowMs) {
  let start = Date.now()
  let n = 0
  this.take = () => {
    const now = Date.now()
    if (now - start > windowMs) { start = now; n = 0 }
    return ++n <= max
  }
}

// ===== Background jobs =====

setInterval(() => {
  // Drop sockets whose session expired or was signed out.
  for (const s of io.sockets.sockets.values()) {
    if (s.data.session && !isLive(s.data.session)) s.conn.close()
  }

  const timeout = state.settings.idleTimeout
  if (timeout > 0) {
    const closed = checkIdleCounters(state, timeout * 60_000)
    if (closed.length) {
      addAudit(state, 'counter:auto-closed', 'system', closed.map(c => c.name).join(', '))
      broadcast()
    }
  }

  // Daily reset at 1:00 AM in the server's time zone (set TZ, e.g. Asia/Muscat).
  if (dailyResetDue(state)) {
    resetQueue(state)
    addAudit(state, 'admin:auto-reset', 'system', 'Daily 1:00 AM reset')
    console.log('✓ Daily queue auto-reset')
    broadcast()
  }
}, 30_000)

http.listen(config.port, () => {
  console.log(`Queue server running on port ${config.port} (time zone ${Intl.DateTimeFormat().resolvedOptions().timeZone})`)
  if (!config.licensePublicKey) console.log('Licensing is off (no LICENSE_PUBLIC_KEY)')
  claimOwnership(state, () => {
    // A newer server is running: send everyone there. /api/status now fails, so
    // the host restarts this one if it is somehow still needed.
    stopping = true
    io.disconnectSockets(true)
  })
  keepAlive()
  setInterval(keepAlive, 6 * 3600_000)
  setTimeout(() => prepareRooms(state), 5000)
  setInterval(() => prepareRooms(state), 3600_000) // picks up new rooms, or what the daily limit left over
})

// ===== Graceful shutdown — save before exit =====
async function shutdown(signal) {
  if (stopping) process.exit(0)
  console.log(`\n${signal} received — saving...`)
  stopping = true // nothing may change after the final save
  http.close()
  io.disconnectSockets(true)
  const ok = await saveStore(state, { force: true })
  console.log(ok ? '✓ Final state saved' : '✗ Final save failed')
  process.exit(ok ? 0 : 1)
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))

// ===== Self-ping to prevent Render free-tier spin-down =====
if (config.externalUrl) {
  setInterval(() => { fetch(`${config.externalUrl}/api/status`).catch(() => {}) }, 14 * 60_000)
  console.log(`✓ Self-ping enabled: ${config.externalUrl}`)
}
