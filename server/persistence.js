// Loading and saving. Uses Supabase when configured, otherwise a JSON file.
//
// Rules this file follows:
//   - A failed read stops the server. Starting with defaults would overwrite
//     real data on the next save.
//   - Every write result is checked. One failing table never blocks the others,
//     and failed writes are retried.
//   - Only rows that changed are written, and only rows this server knows it
//     loaded or wrote are ever deleted.
import { readFileSync, writeFileSync, renameSync, existsSync } from 'fs'
import { join, dirname } from 'path'
import { randomUUID } from 'crypto'
import { fileURLToPath } from 'url'
import { createClient } from '@supabase/supabase-js'
import { IS_PROD } from './config.js'
import { CLINIC_COUNTERS, CLINIC_CATEGORIES } from './clinic-setup.js'
import { cleanSettings } from './validate.js'

const DATA_FILE = process.env.DATA_FILE || join(dirname(fileURLToPath(import.meta.url)), 'data.json')
const { SUPABASE_URL, SUPABASE_SERVICE_KEY } = process.env
const supabase = SUPABASE_URL && SUPABASE_SERVICE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } })
  : null

if (supabase) console.log('✓ Supabase client initialized')
else console.log(`⚠ Supabase not configured — using JSON file storage${IS_PROD ? ' (data is lost if this disk is temporary!)' : ''}`)

export function makeDefault() {
  return {
    license: '',
    counters: structuredClone(CLINIC_COUNTERS),
    categories: structuredClone(CLINIC_CATEGORIES),
    tickets: [],
    nextTicketNumber: 1,
    announcements: [],
    auditLog: [],
    shifts: [],
    branches: [{ id: 'main', name: 'Main Branch', nameAr: 'الفرع الرئيسي' }],
    activeBranch: 'main',
    webhooks: [],
    history: {}, // per-day totals kept after tickets are cleared; no patient data
    lastResetDay: '',
    revoked: {}, // signed-out sessions
    ttsUsage: { day: '', used: 0 }, // recordings made today
    outbox: { audit: [], shifts: new Set() }, // waiting to be written
    settings: {
      soundTheme: 'doorbell',
      languages: ['ar', 'en'],
      uiLang: 'en',
      volume: 0.8,
      theme: 'light',
      accentColor: '#4f8ff7',
      logoUrl: '',
      mediaSlides: [],
      signageInterval: 10,
      idleTimeout: 0,
      smartRouting: false,
      floorMapEnabled: false,
      voiceQuality: 'natural',
      voiceName: 'Kore',
      backgroundTheme: 'none',
      customCSS: '',
      displayLayout: 'classic',
      // Per-language overrides for the spoken announcement. Empty string =
      // fall back to the built-in template in src/utils/i18n.js. Available
      // placeholders: {n} ticket number, {counter} counter name (translated),
      // {category} category name (localized).
      voiceTexts: {
        next: { en: '', ar: '' },
        recall: { en: '', ar: '' },
      },
    },
  }
}

// Unknown settings are dropped here, including the ElevenLabs key that older
// versions stored in the database.
const loadSettings = stored => ({ ...makeDefault().settings, ...cleanSettings(stored) })

// Bring a loaded state into a shape the rest of the code can rely on.
function normalize(state) {
  for (const key of ['counters', 'categories', 'tickets', 'announcements', 'auditLog', 'shifts', 'branches', 'webhooks']) {
    if (!Array.isArray(state[key])) state[key] = []
  }
  for (const key of ['history', 'revoked', 'ttsUsage']) {
    if (!state[key] || typeof state[key] !== 'object' || Array.isArray(state[key])) state[key] = {}
  }
  for (const c of state.counters) {
    if (!Array.isArray(c.categoryIds)) c.categoryIds = []
    if (!Array.isArray(c.stageIds)) c.stageIds = []
  }
  for (const c of state.categories) {
    c.name = String(c.name ?? '')
    if (!Array.isArray(c.stages)) c.stages = []
  }
  for (const w of state.webhooks) if (!Array.isArray(w.events)) w.events = ['*']

  // A counter may only point at a ticket that is being served there...
  for (const c of state.counters) {
    const t = c.currentTicket && state.tickets.find(tk => tk.number === c.currentTicket)
    if (c.currentTicket && (!t || t.status !== 'serving' || t.counterId !== c.id)) c.currentTicket = null
  }
  // ...and a ticket being served must have a counter, or nobody can reach it.
  for (const t of state.tickets) {
    if (t.status === 'serving' && !state.counters.some(c => c.currentTicket === t.number)) {
      Object.assign(t, { status: 'waiting', counterId: null, calledAt: null })
    }
  }
  return state
}

// ---- Mappers between camelCase (app) and snake_case (DB) ----
// stage_id was originally a single TEXT column. To support a counter handling
// multiple stages we store comma-separated stage IDs in the same column.
const dbCounter = c => ({
  id: c.id, name: c.name, operator_name: c.operatorName || '',
  current_ticket: c.currentTicket, status: c.status, category_ids: c.categoryIds,
  stage_id: c.stageIds.filter(Boolean).join(',') || null,
  last_active_at: c.lastActiveAt || 0,
})
const appCounter = r => ({
  id: r.id, name: r.name, operatorName: r.operator_name,
  currentTicket: r.current_ticket, status: r.status, categoryIds: r.category_ids || [],
  stageIds: (r.stage_id || '').split(',').map(s => s.trim()).filter(Boolean),
  lastActiveAt: r.last_active_at,
})
const dbCategory = (c, i) => ({
  id: c.id, name: c.name, name_ar: c.nameAr || '', name_ur: c.nameUr || '',
  name_fr: c.nameFr || '', color: c.color, prefix: c.prefix || '', stages: c.stages, position: i,
})
const appCategory = r => ({
  id: r.id, name: r.name, nameAr: r.name_ar, nameUr: r.name_ur,
  nameFr: r.name_fr, color: r.color, prefix: r.prefix, stages: r.stages || [],
})
// forcedCounterId is intentionally not written: the column may not exist in
// older deployments. The room lock just does not survive a restart.
const dbTicket = t => ({
  number: t.number, display_number: t.displayNumber, category_id: t.categoryId,
  current_stage: t.currentStage || 0, stage_history: t.stageHistory || [],
  status: t.status, counter_id: t.counterId ?? null, created_at: t.createdAt,
  called_at: t.calledAt ?? null, completed_at: t.completedAt ?? null, notes: t.notes || '',
  transfer_history: t.transferHistory || [], held_at: t.heldAt ?? null, held_by_counter_id: t.heldByCounterId ?? null,
})
const appTicket = r => ({
  number: r.number, displayNumber: r.display_number, categoryId: r.category_id,
  currentStage: r.current_stage, stageHistory: r.stage_history || [],
  status: r.status, counterId: r.counter_id, createdAt: r.created_at,
  calledAt: r.called_at, completedAt: r.completed_at, notes: r.notes,
  transferHistory: r.transfer_history || [], heldAt: r.held_at, heldByCounterId: r.held_by_counter_id,
  forcedCounterId: r.forced_counter_id || null,
})
const dbAudit = a => ({ action: a.action, actor: a.actor || '', details: a.details || '', ts: a.timestamp })
const appAudit = r => ({ action: r.action, actor: r.actor, details: r.details, timestamp: r.ts })
const dbShift = s => ({ operator_name: s.operatorName, counter_id: s.counterId, clock_in: s.clockIn, clock_out: s.clockOut })
const appShift = r => ({ id: r.id, operatorName: r.operator_name, counterId: r.counter_id, clockIn: r.clock_in, clockOut: r.clock_out })
const dbBranch = b => ({ id: b.id, name: b.name, name_ar: b.nameAr || '' })
const appBranch = r => ({ id: r.id, name: r.name, nameAr: r.name_ar })
const dbWebhook = w => ({ id: w.id, url: w.url, events: w.events })
const appWebhook = r => ({ id: r.id, url: r.url, events: r.events || ['*'] })

// Tables kept in step row by row. `saved` remembers what the database holds.
const TABLES = [
  { table: 'counters', key: 'id', rows: s => s.counters.map(dbCounter) },
  { table: 'categories', key: 'id', rows: s => s.categories.map(dbCategory) },
  { table: 'tickets', key: 'number', rows: s => s.tickets.map(dbTicket) },
  { table: 'branches', key: 'id', rows: s => s.branches.map(dbBranch) },
  { table: 'webhooks', key: 'id', rows: s => s.webhooks.map(dbWebhook) },
].map(t => ({ ...t, saved: new Map() }))
let savedAppState = ''
let savedAnnouncements = '[]'
let owner = null // set once this server is the one in charge of the database
let onReplaced = () => {}
let replaced = false
let canStoreData = true // app_state.data may be missing in hand-made databases

const must = ({ data, error }, what) => {
  if (error) throw Object.assign(new Error(`${what}: ${error.message || error.code || 'unknown error'}`), { code: error.code })
  return data
}
// The database refused this value, as opposed to being unreachable.
const isBadData = e => /^(22|23)|^PGRST102$/.test(e.code || '')

async function readAll(table, order) {
  const rows = []
  for (let from = 0; ; from += 1000) { // Supabase returns at most 1000 rows at a time
    const page = must(await supabase.from(table).select('*').order(order).range(from, from + 999), `read ${table}`)
    rows.push(...page)
    if (page.length < 1000) return rows
  }
}

async function loadFromSupabase() {
  const [app, cats, ctrs, tks, audit, shifts, ann, brs, whs] = await Promise.all([
    supabase.from('app_state').select('*').eq('id', 1).maybeSingle().then(r => must(r, 'read app_state')),
    readAll('categories', 'position'),
    readAll('counters', 'id'),
    readAll('tickets', 'number'),
    supabase.from('audit_log').select('*').order('ts', { ascending: false }).limit(500).then(r => must(r, 'read audit_log')),
    supabase.from('shifts').select('*').order('id', { ascending: false }).limit(200).then(r => must(r, 'read shifts')),
    readAll('announcements', 'position'),
    readAll('branches', 'id'),
    readAll('webhooks', 'id'),
  ])
  const def = makeDefault()
  canStoreData = !app || 'data' in app
  if (!canStoreData) console.warn('⚠ app_state.data column is missing — analytics history will not survive a restart')

  const state = {
    ...def,
    license: app?.license || '',
    nextTicketNumber: app?.next_ticket_number || 1,
    activeBranch: app?.active_branch || 'main',
    settings: loadSettings(app?.settings),
    history: app?.data?.history || {},
    lastResetDay: app?.data?.lastResetDay || '',
    revoked: app?.data?.revoked || {},
    ttsUsage: { ...def.ttsUsage, ...app?.data?.ttsUsage },
    categories: cats.length ? cats.map(appCategory) : def.categories,
    counters: ctrs.length ? ctrs.map(appCounter) : def.counters,
    tickets: tks.map(appTicket),
    auditLog: audit.map(appAudit),
    shifts: shifts.map(appShift).reverse(), // oldest first, like the live list
    announcements: ann.map(a => a.text),
    branches: brs.length ? brs.map(appBranch) : def.branches,
    webhooks: whs.map(appWebhook),
  }

  // Remember exactly what is stored, before normalize() repairs anything, so
  // repairs and first-run defaults are written by the next save.
  const stored = {
    counters: ctrs.length ? state.counters : [], categories: cats.length ? state.categories : [],
    tickets: state.tickets, branches: brs.length ? state.branches : [], webhooks: state.webhooks,
  }
  for (const t of TABLES) {
    t.saved.clear()
    for (const row of t.rows(stored)) t.saved.set(row[t.key], JSON.stringify(row))
  }
  savedAnnouncements = JSON.stringify(state.announcements)
  savedAppState = ''
  normalize(state)
  // Never hand out a number that is already in use.
  state.nextTicketNumber = Math.max(state.nextTicketNumber, ...state.tickets.map(t => t.number + 1))
  console.log(`✓ Loaded from Supabase: ${state.counters.length} counters, ${state.categories.length} categories, ${state.tickets.length} tickets`)
  return state
}

export async function loadStore({ attempts = 5, delayMs = 2000 } = {}) {
  if (supabase) {
    for (let i = 1; ; i++) {
      try {
        return await loadFromSupabase()
      } catch (e) {
        console.error(`Supabase load failed (attempt ${i}/${attempts}): ${e.message}`)
        if (i >= attempts) throw new Error('Could not read the database. Not starting, so existing data is not overwritten.', { cause: e })
        await new Promise(r => setTimeout(r, delayMs * i))
      }
    }
  }
  if (!existsSync(DATA_FILE)) return makeDefault()
  let raw
  try {
    raw = JSON.parse(readFileSync(DATA_FILE, 'utf-8'))
  } catch (e) {
    throw new Error(`${DATA_FILE} is damaged. Not starting, so it is not overwritten. Restore or remove it.`, { cause: e })
  }
  const def = makeDefault()
  const known = Object.fromEntries(Object.keys(def).filter(k => k in raw).map(k => [k, raw[k]]))
  return normalize({ ...def, ...known, outbox: def.outbox, settings: loadSettings(raw.settings) })
}

// ---- Saving ----

const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n))

async function syncTable(t, rows) {
  const changed = rows.filter(r => t.saved.get(r[t.key]) !== JSON.stringify(r))
  const write = async part => {
    must(await supabase.from(t.table).upsert(part), `save ${t.table}`)
    for (const r of part) t.saved.set(r[t.key], JSON.stringify(r))
  }
  let badRow = null
  for (const part of chunks(changed, 500)) {
    try {
      await write(part)
    } catch (e) {
      if (!isBadData(e)) throw e
      // One bad row must not stop the others from being saved.
      for (const row of part) {
        try { await write([row]) } catch (err) { if (!isBadData(err)) throw err; badRow = err }
      }
    }
  }
  const current = new Set(rows.map(r => r[t.key]))
  const removed = [...t.saved.keys()].filter(k => !current.has(k))
  for (const part of chunks(removed, 100)) {
    must(await supabase.from(t.table).delete().in(t.key, part), `delete from ${t.table}`)
    for (const k of part) t.saved.delete(k)
  }
  if (badRow) throw badRow
}

async function syncAppState(row) {
  const json = JSON.stringify(row)
  if (json === savedAppState) return
  must(await supabase.from('app_state').upsert({ ...row, updated_at: new Date().toISOString() }), 'save app_state')
  savedAppState = json
}

async function syncAnnouncements(list) {
  const json = JSON.stringify(list)
  if (json === savedAnnouncements) return
  const old = must(await supabase.from('announcements').select('id'), 'read announcements')
  // Insert first: if this fails the old announcements are still there.
  if (list.length) must(await supabase.from('announcements').insert(list.map((text, i) => ({ text, position: i }))), 'save announcements')
  if (old.length) must(await supabase.from('announcements').delete().in('id', old.map(o => o.id)), 'delete announcements')
  savedAnnouncements = json
}

async function flushAudit(outbox) {
  while (outbox.audit.length) {
    const batch = outbox.audit.splice(0, 500)
    try {
      must(await supabase.from('audit_log').insert(batch.map(dbAudit)), 'save audit_log')
    } catch (e) {
      if (!isBadData(e)) { outbox.audit.unshift(...batch); throw e }
      for (const [i, entry] of batch.entries()) {
        const { error } = await supabase.from('audit_log').insert([dbAudit(entry)])
        if (!error) continue
        if (isBadData(error)) { console.error('Dropped an audit entry the database refused:', entry.action); continue }
        outbox.audit.unshift(...batch.slice(i))
        throw new Error(`save audit_log: ${error.message}`, { cause: error })
      }
    }
  }
}

async function flushShifts(outbox) {
  for (const shift of [...outbox.shifts]) {
    outbox.shifts.delete(shift)
    try {
      if (shift.id) {
        must(await supabase.from('shifts').update({ clock_out: shift.clockOut }).eq('id', shift.id), 'save shifts')
      } else {
        shift.id = must(await supabase.from('shifts').insert(dbShift(shift)).select('id').single(), 'save shifts').id
      }
    } catch (e) {
      outbox.shifts.add(shift)
      throw e
    }
  }
}

function writeBackup(state) {
  const { outbox: _outbox, ...data } = state
  const tmp = DATA_FILE + '.tmp'
  writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 })
  renameSync(tmp, DATA_FILE) // replace in one step so a crash cannot leave half a file
}

// During a deploy the old and new server run side by side for a while. The
// newest one claims the database; the old one notices before its next save,
// stops, and leaves the data alone instead of overwriting newer tickets.
async function lostOwnership() {
  if (!owner || !canStoreData) return false
  const row = must(await supabase.from('app_state').select('data').eq('id', 1).maybeSingle(), 'check owner')
  const current = row?.data?.owner
  return !!current && current !== owner
}

export async function claimOwnership(state, whenReplaced) {
  if (!supabase || !canStoreData) return
  onReplaced = whenReplaced
  // The first save after this writes the new owner without checking the old one.
  claiming = true
  owner = randomUUID()
  savedAppState = ''
  if (!await saveStore(state, { force: true })) console.error('Could not claim the database yet; will retry with the next save')
}
let claiming = false

async function writeAll(state) {
  const errors = []
  if (replaced) return errors
  if (supabase) {
    try {
      if (!claiming && await lostOwnership()) {
        replaced = true
        console.error('A newer server has taken over the database. This one is stopping.')
        onReplaced()
        return errors
      }
    } catch (e) {
      return [e.message]
    }
    // Take every row up front so one save is a single consistent picture.
    const jobs = TABLES.map(t => [t, t.rows(state)])
    const appRow = {
      id: 1,
      next_ticket_number: state.nextTicketNumber,
      active_branch: state.activeBranch,
      license: state.license,
      roles: {}, // passwords used to be stored here in plain text; keep it empty
      settings: structuredClone(state.settings),
      ...(canStoreData ? { data: { history: structuredClone(state.history), lastResetDay: state.lastResetDay, revoked: { ...state.revoked }, ttsUsage: { ...state.ttsUsage }, owner } } : {}),
    }
    const results = await Promise.allSettled([
      ...jobs.map(([t, rows]) => syncTable(t, rows)),
      syncAppState(appRow),
      syncAnnouncements([...state.announcements]),
      flushAudit(state.outbox),
      flushShifts(state.outbox),
    ])
    for (const r of results) if (r.status === 'rejected') errors.push(r.reason.message)
    if (savedAppState) claiming = false
  }
  try {
    writeBackup(state)
  } catch (e) {
    if (!supabase) errors.push(`write ${DATA_FILE}: ${e.message}`)
  }
  return errors
}

// A free Supabase project is paused after about a week without activity.
export async function keepAlive() {
  if (!supabase || replaced) return
  const { error } = await supabase.from('keep_alive').upsert({ id: 1, pinged_at: new Date().toISOString() })
  if (error) console.warn(`Keep-alive failed: ${error.message} (run server/migrations/001-keep-alive.sql once)`)
}

// Voice recordings, kept so each one is made only once. Works without the table
// (server/migrations/003-voice-clips.sql), just not across restarts.
export const voiceLibrary = {
  async get(key) {
    if (!supabase) return null
    const { data, error } = await supabase.from('voice_clips').select('rate,pcm').eq('key', key).maybeSingle()
    return error || !data ? null : { rate: data.rate, pcm: Buffer.from(data.pcm, 'base64') }
  },
  async put(key, { rate, pcm }) {
    if (!supabase || replaced) return
    const { error } = await supabase.from('voice_clips').upsert({ key, rate, pcm: pcm.toString('base64') })
    if (error && !/voice_clips/.test(error.message)) throw new Error(error.message)
  },
}

const SAVE_DELAY = 2000
let timer = null
let queue = Promise.resolve()
let failures = 0

// Saves never overlap: each one waits for the previous to finish.
function runSave(state) {
  clearTimeout(timer)
  timer = null
  const result = queue.then(() => writeAll(state)).catch(e => [e.message])
  queue = result.then(errors => {
    if (!errors.length) { failures = 0; return }
    failures++
    console.error(`Save failed (will retry): ${errors.join('; ')}`)
    if (!timer) timer = setTimeout(() => runSave(state), Math.min(60_000, SAVE_DELAY * 2 ** Math.min(failures, 5)))
  })
  return result.then(errors => errors.length === 0)
}

// Normal calls are grouped into one save every two seconds. `force` saves now
// and resolves to whether everything was written.
export async function saveStore(state, { force = false } = {}) {
  if (force) return runSave(state)
  if (!timer) timer = setTimeout(() => runSave(state), SAVE_DELAY)
  return true
}
