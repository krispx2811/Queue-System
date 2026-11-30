// Queue logic. Works only on the in-memory state; persistence.js saves it.

// ---- Ticket operations ----

export function takeTicket(state, categoryId) {
  const number = state.nextTicketNumber++
  const cat = state.categories.find(c => c.id === categoryId)
  const prefix = cat?.prefix || ''
  const ticket = {
    number,
    displayNumber: prefix ? `${prefix}-${String(number).padStart(3, '0')}` : String(number).padStart(3, '0'),
    categoryId,
    currentStage: 0,
    stageHistory: [],
    status: 'waiting',
    counterId: null,
    createdAt: Date.now(),
    calledAt: null,
    completedAt: null,
    notes: '',
    transferHistory: [],
  }
  state.tickets.push(ticket)
  return ticket
}

// When the operator clicks Call Next, decide what to do with the patient
// they were just serving:
//   - If the patient was at one of THIS counter's normal stages, treat
//     Call Next as "done at this stage, move them along the linear workflow
//     to the next stage." This is the Reception → OPD → ... flow.
//   - If the patient was manually picked from a stage outside this counter's
//     scope (e.g. OPD pulling an eye-drops patient out of the waiting
//     sidebar), don't silently shove them down a workflow they didn't ask
//     for — mark them served. The operator is in charge of using Send To
//     if they want a specific destination.
function autoMoveCurrent(state, counter) {
  if (!counter.currentTicket) return
  const prev = state.tickets.find(t => t.number === counter.currentTicket)
  if (!prev || prev.status !== 'serving') return
  const cat = state.categories.find(c => c.id === prev.categoryId)
  const stages = cat?.stages || []
  const currentIdx = prev.currentStage || 0
  const currentStageId = stages[currentIdx]?.id

  if (stages[currentIdx]) {
    prev.stageHistory = prev.stageHistory || []
    prev.stageHistory.push({
      stage: currentIdx,
      stageName: stages[currentIdx].name,
      counterId: counter.id,
      calledAt: prev.calledAt,
      completedAt: Date.now(),
    })
  }

  const handlesStage =
    !counter.stageIds || counter.stageIds.length === 0 ||
    (currentStageId && counter.stageIds.includes(currentStageId))

  if (handlesStage && currentIdx + 1 < stages.length) {
    prev.currentStage = currentIdx + 1
    prev.status = 'waiting'
    prev.counterId = null
    prev.calledAt = null
  } else {
    prev.status = 'served'
    prev.completedAt = Date.now()
  }
}

export function callNext(state, counterId, specificTicketNumber = null) {
  const counter = state.counters.find(c => c.id === counterId)
  if (!counter || counter.status === 'closed') return null

  // Either advance the previous patient to the next workflow stage (if this
  // counter handles that stage) or mark them served (if they were a manual
  // out-of-scope pick).
  autoMoveCurrent(state, counter)

  // If the operator picked a specific ticket from the waiting list (e.g. an
  // eye-drops patient OPD wants to call now), grab that one and bypass the
  // stage/category filter — the operator made an explicit choice.
  let next
  if (specificTicketNumber != null) {
    next = state.tickets.find(t => t.number === specificTicketNumber && t.status === 'waiting')
    if (!next) {
      counter.currentTicket = null
      return null
    }
  } else {
    // Find next waiting ticket — prioritize tickets forced to this counter,
    // then filter by category/stage assignment.
    const validCategories = counter.categoryIds.length > 0 ? counter.categoryIds : state.categories.map(c => c.id)
    const waiting = state.tickets
      .filter(t => {
        if (t.status !== 'waiting') return false
        // Forced-to-this-counter takes priority and bypasses category/stage filters
        if (t.forcedCounterId) return t.forcedCounterId === counterId
        if (!validCategories.includes(t.categoryId)) return false
        // Stage filtering: if counter has stageIds, only serve tickets whose
        // current stage is one of those.
        if (counter.stageIds && counter.stageIds.length > 0) {
          const cat = state.categories.find(c => c.id === t.categoryId)
          const ticketStage = cat?.stages?.[t.currentStage || 0]
          if (!ticketStage || !counter.stageIds.includes(ticketStage.id)) return false
        }
        return true
      })
      .sort((a, b) => {
        // Forced transfers first, then by ticket number
        if (a.forcedCounterId && !b.forcedCounterId) return -1
        if (b.forcedCounterId && !a.forcedCounterId) return 1
        return a.number - b.number
      })

    next = waiting[0]
  }
  if (!next) {
    counter.currentTicket = null
    return null
  }

  next.status = 'serving'
  next.counterId = counterId
  next.forcedCounterId = null
  counter.lastActiveAt = Date.now()
  next.calledAt = Date.now()
  counter.currentTicket = next.number
  return next
}

export function recallTicket(state, counterId) {
  const counter = state.counters.find(c => c.id === counterId)
  if (!counter || !counter.currentTicket) return null
  const ticket = state.tickets.find(t => t.number === counter.currentTicket)
  return ticket || null
}

export function skipTicket(state, counterId) {
  const counter = state.counters.find(c => c.id === counterId)
  if (!counter || !counter.currentTicket) return null

  const ticket = state.tickets.find(t => t.number === counter.currentTicket)
  if (ticket) {
    ticket.status = 'skipped'
    ticket.completedAt = Date.now()
  }
  counter.currentTicket = null
  return ticket
}

export function completeTicket(state, counterId) {
  const counter = state.counters.find(c => c.id === counterId)
  if (!counter || !counter.currentTicket) return null

  const ticket = state.tickets.find(t => t.number === counter.currentTicket)
  if (ticket) {
    ticket.status = 'served'
    ticket.completedAt = Date.now()
  }
  counter.currentTicket = null
  return ticket
}

export function transferTicket(state, ticketNumber, toCategoryId, toCounterId = null) {
  const ticket = state.tickets.find(t => t.number === ticketNumber)
  if (!ticket) return null

  ticket.transferHistory = ticket.transferHistory || []
  ticket.transferHistory.push({
    fromCategoryId: ticket.categoryId,
    fromCounterId: ticket.counterId,
    at: Date.now(),
  })

  // Free any counter still holding this ticket — not just ticket.counterId.
  // Iterating defends against the rare case where a previous code path
  // cleared the ticket's counterId without clearing the counter's
  // currentTicket, which left the ticket showing in both "now serving"
  // and "waiting" on the Display.
  for (const c of state.counters) {
    if (c.currentTicket === ticketNumber) c.currentTicket = null
  }

  if (toCategoryId && toCategoryId !== ticket.categoryId) {
    const cat = state.categories.find(c => c.id === toCategoryId)
    if (cat) {
      ticket.categoryId = toCategoryId
      // Keep the stage inside the new workflow, or no counter would ever match it.
      ticket.currentStage = Math.max(0, Math.min(ticket.currentStage || 0, cat.stages.length - 1))
    }
  }
  ticket.status = 'waiting'
  ticket.counterId = null
  ticket.calledAt = null
  ticket.forcedCounterId = null

  const dest = toCounterId ? state.counters.find(c => c.id === toCounterId) : null
  if (dest && dest.currentTicket) {
    // Busy: wait for that counter instead of pushing out its current patient.
    ticket.forcedCounterId = dest.id
  } else if (dest) {
    ticket.status = 'serving'
    ticket.counterId = dest.id
    ticket.calledAt = Date.now()
    dest.currentTicket = ticketNumber
  }

  return ticket
}

// Transfer a patient to a specific room/counter (same stage, different counter)
// Sets forcedCounterId so only that counter can pick them up.
export function transferToRoom(state, ticketNumber, toCounterId) {
  const ticket = state.tickets.find(t => t.number === ticketNumber)
  if (!ticket) return null

  const dest = state.counters.find(c => c.id === toCounterId)
  if (!dest) return null

  ticket.transferHistory = ticket.transferHistory || []
  ticket.transferHistory.push({
    fromCounterId: ticket.counterId,
    toCounterId,
    at: Date.now(),
    type: 'room',
  })

  // Free any counter still holding this ticket (see transferTicket).
  for (const c of state.counters) {
    if (c.currentTicket === ticketNumber) c.currentTicket = null
  }

  // Align ticket stage with destination counter's stage (if it has any).
  // When the counter handles multiple stages, prefer the ticket's current
  // stage if it's already covered; otherwise jump to the first stage the
  // destination counter handles.
  if (dest.stageIds && dest.stageIds.length > 0) {
    const cat = state.categories.find(c => c.id === ticket.categoryId)
    const stages = cat?.stages || []
    const currentStageObj = stages[ticket.currentStage || 0]
    if (!currentStageObj || !dest.stageIds.includes(currentStageObj.id)) {
      const stageIdx = stages.findIndex(s => dest.stageIds.includes(s.id))
      if (stageIdx !== -1) ticket.currentStage = stageIdx
    }
  }

  // Send to waiting; lock to the destination counter
  ticket.status = 'waiting'
  ticket.counterId = null
  ticket.calledAt = null
  ticket.forcedCounterId = toCounterId

  return ticket
}

export function holdTicket(state, counterId) {
  const counter = state.counters.find(c => c.id === counterId)
  if (!counter || !counter.currentTicket) return null

  const ticket = state.tickets.find(t => t.number === counter.currentTicket)
  if (ticket) {
    ticket.status = 'held'
    ticket.heldAt = Date.now()
    ticket.heldByCounterId = counterId
  }
  counter.currentTicket = null
  return ticket
}

export function unholdTicket(state, ticketNumber, counterId) {
  const ticket = state.tickets.find(t => t.number === ticketNumber && t.status === 'held')
  if (!ticket) return null

  const counter = state.counters.find(c => c.id === counterId)
  if (!counter) return null

  // Complete current ticket at counter if any
  if (counter.currentTicket) {
    const prev = state.tickets.find(t => t.number === counter.currentTicket)
    if (prev && prev.status === 'serving') {
      prev.status = 'served'
      prev.completedAt = Date.now()
    }
  }

  ticket.status = 'serving'
  ticket.counterId = counterId
  ticket.calledAt = Date.now()
  ticket.heldAt = null
  counter.currentTicket = ticket.number
  counter.lastActiveAt = Date.now()
  return ticket
}

// Remove a counter without losing anyone: its current patient goes back to
// waiting, and patients reserved for it become available to other counters.
export function deleteCounter(state, counterId) {
  const counter = state.counters.find(c => c.id === counterId)
  if (!counter || state.counters.length <= 1) return null
  for (const t of state.tickets) {
    if (t.status === 'serving' && t.counterId === counterId) {
      t.status = 'waiting'
      t.counterId = null
      t.calledAt = null
    }
    if (t.forcedCounterId === counterId) t.forcedCounterId = null
  }
  state.counters = state.counters.filter(c => c.id !== counterId)
  return counter
}

export function addNote(state, ticketNumber, note) {
  const ticket = state.tickets.find(t => t.number === ticketNumber)
  if (ticket) ticket.notes = note
  return ticket
}

const BUCKET_LABELS = ['<1m', '1-2m', '2-5m', '5-10m', '10-15m', '15m+']
const BUCKET_LIMITS = [1, 2, 5, 10, 15, Infinity]

export function dayKey(ms) {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Per-day totals for a list of tickets. Counts only — no patient data.
function summarize(tickets) {
  const days = {}
  for (const t of tickets) {
    const d = days[dayKey(t.createdAt)] ??= { issued: 0, served: 0, waits: BUCKET_LIMITS.map(() => 0) }
    d.issued++
    if (t.status !== 'served') continue
    d.served++
    if (t.calledAt) {
      const min = (t.calledAt - t.createdAt) / 60000
      d.waits[BUCKET_LIMITS.findIndex(limit => min < limit)]++
    }
  }
  return days
}

function mergeDays(a, b) {
  const out = { ...a }
  for (const [day, d] of Object.entries(b)) {
    const o = out[day]
    out[day] = o
      ? { issued: o.issued + d.issued, served: o.served + d.served, waits: d.waits.map((n, i) => n + (o.waits?.[i] || 0)) }
      : d
  }
  return out
}

// History from earlier resets plus whatever is in the queue now.
const allDays = state => mergeDays(state.history, summarize(state.tickets))

const HISTORY_DAYS = 400

// Clears the queue but keeps daily totals so weekly/monthly charts still work.
export function resetQueue(state) {
  const merged = allDays(state)
  state.history = Object.fromEntries(Object.keys(merged).sort().slice(-HISTORY_DAYS).map(k => [k, merged[k]]))
  state.tickets = []
  state.nextTicketNumber = 1
  state.counters.forEach(c => { c.currentTicket = null })
}

// The daily reset is due once per day after resetHour. Tracking the day means
// a server that was asleep at that time still resets when it wakes, and a
// restart does not reset twice.
export function dailyResetDue(state, now = new Date(), resetHour = 1) {
  const today = dayKey(now.getTime())
  if (state.lastResetDay === today || now.getHours() < resetHour) return false
  const firstRun = !state.lastResetDay
  state.lastResetDay = today
  return !firstRun
}

export function getAnalytics(state) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const todayMs = today.getTime()

  const todayTickets = state.tickets.filter(t => t.createdAt >= todayMs)
  const served = todayTickets.filter(t => t.status === 'served')

  // avg service time
  const serviceTimes = served
    .filter(t => t.calledAt && t.completedAt)
    .map(t => (t.completedAt - t.calledAt) / 1000)
  const avgServiceTime = serviceTimes.length > 0
    ? Math.round(serviceTimes.reduce((a, b) => a + b, 0) / serviceTimes.length)
    : 0

  // avg wait time
  const waitTimes = served
    .filter(t => t.calledAt)
    .map(t => (t.calledAt - t.createdAt) / 1000)
  const avgWaitTime = waitTimes.length > 0
    ? Math.round(waitTimes.reduce((a, b) => a + b, 0) / waitTimes.length)
    : 0

  // peak hours (0-23)
  const hourCounts = Array(24).fill(0)
  todayTickets.forEach(t => {
    const h = new Date(t.createdAt).getHours()
    hourCounts[h]++
  })

  // category breakdown
  const categoryBreakdown = {}
  todayTickets.forEach(t => {
    categoryBreakdown[t.categoryId] = (categoryBreakdown[t.categoryId] || 0) + 1
  })

  return {
    totalIssued: todayTickets.length,
    totalServed: served.length,
    totalWaiting: todayTickets.filter(t => t.status === 'waiting').length,
    totalSkipped: todayTickets.filter(t => t.status === 'skipped').length,
    avgServiceTime,
    avgWaitTime,
    hourCounts,
    categoryBreakdown,
  }
}

// ---- Queue position and wait estimate ----
// Patients wait for a *stage* (Reception, OPD, ...), whatever their visit type,
// because that is how Call Next picks them. Categories without stages are their
// own line. The kiosk, the ticket and the tracking page all use these.
const DEFAULT_SERVICE_MS = 2 * 60_000

function lineOf(state, categoryId, stageIndex = 0) {
  const stage = state.categories.find(c => c.id === categoryId)?.stages[stageIndex]
  return stage ? `stage:${stage.id}` : `category:${categoryId}`
}

function inLine(state, line, forcedCounterId = null) {
  return state.tickets.filter(t => t.status === 'waiting' &&
    lineOf(state, t.categoryId, t.currentStage || 0) === line &&
    (t.forcedCounterId || null) === forcedCounterId)
}

// Average of recent visits to this line, ignoring accidental clicks and
// patients left open for a very long time.
function averageService(state, line) {
  const times = []
  const add = (from, to) => { const ms = to - from; if (from && ms >= 15_000 && ms <= 45 * 60_000) times.push([to, ms]) }
  for (const t of state.tickets) {
    for (const h of t.stageHistory || []) if (lineOf(state, t.categoryId, h.stage) === line) add(h.calledAt, h.completedAt)
    const lastStageLogged = t.stageHistory?.at(-1)?.completedAt === t.completedAt
    if (t.status === 'served' && !lastStageLogged && lineOf(state, t.categoryId, t.currentStage || 0) === line) add(t.calledAt, t.completedAt)
  }
  const recent = times.sort((a, b) => b[0] - a[0]).slice(0, 20)
  if (recent.length < 3) return DEFAULT_SERVICE_MS
  return recent.reduce((sum, [, ms]) => sum + ms, 0) / recent.length
}

function estimateMinutes(state, line, ahead, forcedCounterId = null) {
  if (!ahead) return 0
  const stageId = line.startsWith('stage:') ? line.slice(6) : null
  const counters = forcedCounterId ? 1 : state.counters.filter(c => c.status === 'open' && (
    stageId ? !c.stageIds.length || c.stageIds.includes(stageId)
      : !c.categoryIds.length || c.categoryIds.includes(line.slice(9)))).length
  return Math.max(1, Math.round(ahead * averageService(state, line) / Math.max(1, counters) / 60_000))
}

export function getTicketPosition(state, ticket) {
  if (ticket.status !== 'waiting') return { position: 0, estimatedWait: 0 }
  const forced = ticket.forcedCounterId || null
  const line = lineOf(state, ticket.categoryId, ticket.currentStage || 0)
  const ahead = inLine(state, line, forced).filter(t => t.number < ticket.number).length
  return { position: ahead + 1, estimatedWait: estimateMinutes(state, line, ahead, forced) }
}

export function getAdvancedAnalytics(state) {
  const now = Date.now()
  const allServed = state.tickets.filter(t => t.status === 'served' && t.calledAt && t.completedAt)

  const days = allDays(state)
  const weeklyTrends = []
  for (let d = 6; d >= 0; d--) {
    const day = new Date(now)
    day.setDate(day.getDate() - d)
    const totals = days[dayKey(day.getTime())]
    weeklyTrends.push({
      date: day.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
      dayName: day.toLocaleDateString('en-US', { weekday: 'short' }),
      issued: totals?.issued || 0,
      served: totals?.served || 0,
    })
  }

  // Busiest day of week (all recorded days)
  const dayOfWeekCounts = Array(7).fill(0)
  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  for (const [key, totals] of Object.entries(days)) {
    dayOfWeekCounts[new Date(`${key}T12:00:00`).getDay()] += totals.issued
  }

  // Operator performance
  const operatorStats = Object.create(null)
  state.counters.forEach(c => {
    if (!c.operatorName) return
    const opTickets = allServed.filter(t => t.counterId === c.id)
    const serviceTimes = opTickets.map(t => (t.completedAt - t.calledAt) / 1000)
    operatorStats[c.operatorName] = {
      counterId: c.id,
      counterName: c.name,
      totalServed: opTickets.length,
      avgServiceTime: serviceTimes.length > 0 ? Math.round(serviceTimes.reduce((a, b) => a + b, 0) / serviceTimes.length) : 0,
    }
  })

  // Service time by category
  const categoryServiceTimes = {}
  state.categories.forEach(cat => {
    const catServed = allServed.filter(t => t.categoryId === cat.id)
    const times = catServed.map(t => (t.completedAt - t.calledAt) / 1000)
    categoryServiceTimes[cat.id] = {
      name: cat.name,
      color: cat.color,
      totalServed: catServed.length,
      avgServiceTime: times.length > 0 ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : 0,
    }
  })

  return { weeklyTrends, dayOfWeekCounts, dayNames, operatorStats, categoryServiceTimes }
}

// Smart routing — find the best counter for a ticket
export function findBestCounter(state, categoryId, stageId = null) {
  const eligible = state.counters.filter(c => {
    if (c.status === 'closed' || !c.operatorName) return false
    if (c.categoryIds.length > 0 && !c.categoryIds.includes(categoryId)) return false
    // If we're routing for a specific stage, counter must serve that stage
    // (counters with no stage restriction match any).
    if (stageId && c.stageIds && c.stageIds.length > 0 && !c.stageIds.includes(stageId)) return false
    return true
  })
  if (eligible.length === 0) return null

  return eligible.sort((a, b) => {
    const aLoad = state.tickets.filter(t => t.counterId === a.id && t.status === 'serving').length
    const bLoad = state.tickets.filter(t => t.counterId === b.id && t.status === 'serving').length
    return aLoad - bLoad
  })[0]
}

// Advance ticket to next stage (medical workflow)
// Advance ticket to a specific stage (by index) or the next stage if not provided.
// Pass targetStageId to jump to a specific stage by its id (non-linear routing).
export function advanceTicket(state, counterId, targetStageId = null) {
  const counter = state.counters.find(c => c.id === counterId)
  if (!counter || !counter.currentTicket) return null

  const ticket = state.tickets.find(t => t.number === counter.currentTicket)
  if (!ticket) return null

  const cat = state.categories.find(c => c.id === ticket.categoryId)
  const stages = cat?.stages || []
  const currentStageIdx = ticket.currentStage || 0

  // Record stage completion in history
  if (stages[currentStageIdx]) {
    ticket.stageHistory = ticket.stageHistory || []
    ticket.stageHistory.push({
      stage: currentStageIdx,
      stageName: stages[currentStageIdx].name,
      counterId,
      calledAt: ticket.calledAt,
      completedAt: Date.now(),
    })
  }

  // Determine target stage
  let targetIdx
  if (targetStageId) {
    targetIdx = stages.findIndex(s => s.id === targetStageId)
    if (targetIdx === -1) targetIdx = currentStageIdx + 1
  } else {
    targetIdx = currentStageIdx + 1
  }

  // If target is valid, route there
  if (targetIdx >= 0 && targetIdx < stages.length) {
    ticket.currentStage = targetIdx
    ticket.status = 'waiting'
    ticket.counterId = null
    ticket.calledAt = null
    counter.currentTicket = null
    counter.lastActiveAt = Date.now()
    return { ticket, nextStage: stages[targetIdx], finished: false }
  }

  // Otherwise — complete the ticket
  ticket.status = 'served'
  ticket.completedAt = Date.now()
  counter.currentTicket = null
  counter.lastActiveAt = Date.now()
  return { ticket, nextStage: null, finished: true }
}

// Check and close idle counters
export function checkIdleCounters(state, timeoutMs) {
  if (!timeoutMs || timeoutMs <= 0) return []
  const now = Date.now()
  const closed = []
  state.counters.forEach(c => {
    if (c.status === 'open' && c.operatorName && !c.currentTicket) {
      const lastActive = c.lastActiveAt || 0
      if (lastActive > 0 && (now - lastActive) > timeoutMs) {
        c.status = 'closed'
        closed.push(c)
      }
    }
  })
  return closed
}

// What a new patient in each category would face right now.
export function getCategoryWaitTimes(state) {
  return Object.fromEntries(state.categories.map(cat => {
    const line = lineOf(state, cat.id)
    const waiting = inLine(state, line).length
    return [cat.id, { waiting, estWaitMin: estimateMinutes(state, line, waiting) }]
  }))
}

// ---- Audit Log ----
export function addAudit(state, action, actor, details = '') {
  const entry = { action, actor, details, timestamp: Date.now() }
  state.auditLog.unshift(entry)
  if (state.auditLog.length > 500) state.auditLog.length = 500
  state.outbox.audit.push(entry)
  if (state.outbox.audit.length > 5000) state.outbox.audit.shift() // database unreachable for a long time
  return entry
}

// ---- Shifts ----
export function clockIn(state, operatorName, counterId) {
  const shift = { operatorName, counterId, clockIn: Date.now(), clockOut: null }
  state.shifts.push(shift)
  if (state.shifts.length > 500) state.shifts.shift()
  state.outbox.shifts.add(shift)
  return shift
}

export function clockOut(state, operatorName) {
  const shift = [...state.shifts].reverse().find(s => s.operatorName === operatorName && !s.clockOut)
  if (shift) {
    shift.clockOut = Date.now()
    state.outbox.shifts.add(shift)
  }
  return shift
}

// ---- Monthly Analytics ----
export function getMonthlyAnalytics(state) {
  const now = Date.now()
  const days = allDays(state)
  const monthlyTrends = []
  const buckets = BUCKET_LIMITS.map(() => 0)
  for (let d = 29; d >= 0; d--) {
    const day = new Date(now)
    day.setDate(day.getDate() - d)
    const totals = days[dayKey(day.getTime())]
    monthlyTrends.push({
      date: day.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      served: totals?.served || 0,
      issued: totals?.issued || 0,
    })
    totals?.waits?.forEach((n, i) => { buckets[i] += n })
  }
  return { monthlyTrends, waitHistogram: { buckets, labels: BUCKET_LABELS } }
}
