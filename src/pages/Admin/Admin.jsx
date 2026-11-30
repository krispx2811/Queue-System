import { useEffect, useState, useCallback } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { useSocket } from '../../context/SocketContext'
import { testSpeak } from '../../hooks/useVoice'
import { padNumber, formatTime, locale } from '../../utils/formatters'
import { ticketsToCSV, downloadCSV } from '../../utils/csv'
import { SOUND_THEMES, playChime } from '../../utils/sounds'
import { LANGUAGES, roomLabel, categoryLabel } from '../../utils/i18n'
import { ink } from '../../utils/color'
import { L } from '../../utils/staffText'
import { DISPLAY_LAYOUTS } from '../../utils/layouts'
import DraftField from '../../components/DraftField'
import { PageHead, Empty, NowCard, HelpPanel, useHelp } from '../../components/Guide'
import { actionName } from '../../utils/actions'
import { pieces } from '../../utils/announce'
import './Admin.css'

const VOICES = [
  ...['Kore', 'Aoede', 'Leda', 'Zephyr', 'Sulafat'].map(id => ({ id, gender: 'Female' })),
  ...['Charon', 'Fenrir', 'Orus', 'Puck', 'Iapetus'].map(id => ({ id, gender: 'Male' })),
]

const SECTION_NAMES = {
  services: 'Visit types', counters: 'Counters', branches: 'Branches', webhooks: 'Connections',
  log: 'Activity', shifts: 'Shifts', access: 'Passwords',
  appearance: 'Appearance', sound: 'Sound & Voice', display: 'Display', automation: 'Automation', signage: 'Signage', advanced: 'Advanced',
}

// Title and explanation of each section
const SECTION_HEADS = {
  services: ['Visit types', 'What patients can choose on the kiosk, and the steps each visit goes through. The letter is printed on the ticket.'],
  counters: ['Counters', 'Your rooms and desks. Choose which steps each one handles; nothing selected means all.'],
  branches: ['Branches', 'A label for this location. All branches share one queue.'],
  webhooks: ['Connections', 'For developers: send queue events to another system. Patient names are never sent. Leave empty if unsure.'],
  log: ['Activity', 'Everything that happened, newest first.'],
  shifts: ['Shifts', 'When staff joined and left their rooms.'],
  access: ['Passwords', 'Who can sign in and what they can do.'],
  appearance: ['Appearance', 'Language, colors and your logo.'],
  sound: ['Sound & Voice', 'What patients hear when their number is called.'],
  display: ['Display', 'How the TV in the waiting room looks.'],
  automation: ['Automation', 'Things the system does by itself.'],
  signage: ['Signage', 'Pictures or videos that take turns with the queue on the TV.'],
  advanced: ['Advanced', 'Rarely needed. Ask before changing these.'],
}

const WAYS_IN = [
  ['Admin', 'ADMIN_PASSWORD', 'Everything, including settings.', '12 hours'],
  ['Staff', 'OPERATOR_PASSWORD', 'Call and move patients.', '12 hours'],
  ['TV', 'SCREEN_PASSWORD', 'Shows the queue. Cannot change anything.', 'Until signed out'],
  ['Kiosk', 'KIOSK_PASSWORD', 'Takes tickets. Sees no names.', 'Until signed out'],
]

export default function Admin() {
  const { state, emit, login, logout, notify } = useSocket()
  const [counterId, setCounterId] = useState(() => {
    const saved = sessionStorage.getItem('queueCounterId')
    return saved ? parseInt(saved) : null
  })
  const [operatorName, setOperatorName] = useState(() => sessionStorage.getItem('queueOperatorName') || '')
  const isAdmin = state.role === 'admin'
  const lang = state.settings.uiLang || 'en'
  const [adminPwInput, setAdminPwInput] = useState('')
  const [adminPwError, setAdminPwError] = useState('')
  // A question to answer before something is deleted: { title, body, confirm, run }
  const [ask, setAsk] = useState(null)
  // Tick once a minute so wait-time labels in the waiting sidebar update
  // without needing fresh state from the server.
  const [, setNowTick] = useState(0)
  useEffect(() => {
    const i = setInterval(() => setNowTick(n => n + 1), 30000)
    return () => clearInterval(i)
  }, [])

  // Do something, then say that it worked. Failures are reported by emit itself.
  const act = useCallback((event, data, done = L('Saved')) => emit(event, data).then(r => {
    if (r && !r.error) notify(typeof done === 'function' ? done(r) : done)
    return r
  }), [emit, notify])

  const updateSettings = useCallback((updates) => { act('settings:update', updates) }, [act])

  // Persist session
  useEffect(() => {
    if (counterId) sessionStorage.setItem('queueCounterId', counterId)
    else sessionStorage.removeItem('queueCounterId')
  }, [counterId])
  useEffect(() => {
    if (operatorName) sessionStorage.setItem('queueOperatorName', operatorName)
    else sessionStorage.removeItem('queueOperatorName')
  }, [operatorName])

  const handleAdminLogin = async () => {
    if (!adminPwInput) return
    const res = await login(adminPwInput)
    setAdminPwInput('')
    if (res.error) { setAdminPwError(res.error); return }
    if (res.role !== 'admin') { setAdminPwError(L('That is not the admin password')); return }
    setAdminPwError('')
    if (tab === 'admin-login') goTo('queue')
  }
  const [searchParams, setSearchParams] = useSearchParams()
  // The address bar decides the page, so links, Back and Forward all work.
  const tab = searchParams.get('tab') || 'queue'
  const sectionParam = searchParams.get('section') || ''
  const sectionDefaults = { categories: 'services', audit: 'log', settings: 'appearance' }
  // Each top-level tab has multiple sub-sections; track which sub-sections
  // belong to which tab so a stale URL section param doesn't bleed into the
  // wrong tab and silently hide all content (which is what was making the
  // page blank when clicking a sidebar tab item).
  const VALID_SECTIONS = {
    categories: ['services', 'counters', 'branches', 'webhooks'],
    audit: ['log', 'shifts', 'access'],
    settings: ['appearance', 'sound', 'display', 'automation', 'signage', 'advanced'],
  }
  // An unknown section falls back to the first one of the tab.
  const section = (VALID_SECTIONS[tab]?.includes(sectionParam) ? sectionParam : null)
    || sectionDefaults[tab]
    || ''
  const showSection = (id) => section === id
  const goTo = (nextTab, nextSection) => {
    setSearchParams(nextSection ? { tab: nextTab, section: nextSection } : { tab: nextTab })
  }
  const help = useHelp(tab === 'queue')
  const [transferModal, setTransferModal] = useState(null)
  const [noteModal, setNoteModal] = useState(null)
  const [noteText, setNoteText] = useState('')
  const [announcementText, setAnnouncementText] = useState('')
  const [analytics, setAnalytics] = useState(null)
  const [advAnalytics, setAdvAnalytics] = useState(null)
  const [slideUrl, setSlideUrl] = useState('')
  const [renameId, setRenameId] = useState(null)
  const [renameName, setRenameName] = useState('')
  const [newCatName, setNewCatName] = useState('')
  const [newCatNameAr, setNewCatNameAr] = useState('')
  const [newCatColor, setNewCatColor] = useState('#4f8ff7')
  const [webhookUrl, setWebhookUrl] = useState('')
  const [monthlyData, setMonthlyData] = useState(null)
  const [newBranchName, setNewBranchName] = useState('')

  const heldTickets = state.tickets.filter(t => t.status === 'held')

  const counter = state.counters.find(c => c.id === counterId)
  const currentTicket = counter?.currentTicket
    ? state.tickets.find(t => t.number === counter.currentTicket)
    : null

  // Stage info for current ticket
  const currentTicketCategory = currentTicket ? state.categories.find(c => c.id === currentTicket.categoryId) : null
  const currentStages = currentTicketCategory?.stages || []
  const currentStageIdx = currentTicket?.currentStage || 0
  const currentStageObj = currentStages[currentStageIdx] || null
  const hasMultiStage = currentStages.length > 1

  const waiting = state.tickets.filter(t => t.status === 'waiting')
  const allStages = [...new Map(state.categories.flatMap(c => c.stages || []).map(st => [st.id, st])).values()]
  const served = state.tickets.filter(t => t.status === 'served')

  const handleJoin = () => {
    if (!counterId || !operatorName.trim()) return
    act('counter:register', { counterId, operatorName: operatorName.trim() }, L('You are at {room}', { room: roomLabel(counter?.name, lang) }))
  }

  // Compute the ticket the server would pick on a plain Call Next so we can
  // show it in the confirmation modal. Mirrors the filter in callNext on the
  // server (forced > category > stage > number ascending).
  const peekNextTicket = () => {
    if (!counter) return null
    const validCategories = counter.categoryIds.length > 0 ? counter.categoryIds : state.categories.map(c => c.id)
    return state.tickets
      .filter(t => {
        if (t.status !== 'waiting') return false
        if (t.forcedCounterId) return t.forcedCounterId === counter.id
        if (!validCategories.includes(t.categoryId)) return false
        if (counter.stageIds && counter.stageIds.length > 0) {
          const cat = state.categories.find(c => c.id === t.categoryId)
          const ticketStage = cat?.stages?.[t.currentStage || 0]
          if (!ticketStage || !counter.stageIds.includes(ticketStage.id)) return false
        }
        return true
      })
      .sort((a, b) => {
        if (a.forcedCounterId && !b.forcedCounterId) return -1
        if (b.forcedCounterId && !a.forcedCounterId) return 1
        return a.number - b.number
      })[0] || null
  }

  // callConfirm: null | { ticket: <Ticket|null>, specific: boolean }
  // - null: modal closed
  // - { ticket: T, specific: false }: about to call the next-in-queue T (Call Next button)
  // - { ticket: T, specific: true }: about to call the specific T from waiting list
  // - { ticket: null }: no eligible patient at this counter's stages
  const [callConfirm, setCallConfirm] = useState(null)

  const handleCallNext = () => {
    if (counterId) setCallConfirm({ ticket: peekNextTicket(), specific: false })
  }

  const handleCallSpecific = (ticket) => {
    if (counterId && ticket) setCallConfirm({ ticket, specific: true })
  }

  const label = t => t?.displayNumber || padNumber(t?.number)
  const room = roomLabel(counter?.name, lang)
  const undo = t => ({ action: { label: L('Undo'), run: () => act('ticket:restore', { ticketNumber: t.number }, L('{n} is waiting again', { n: label(t) })) } })

  const confirmCall = () => {
    const specific = callConfirm?.specific && callConfirm.ticket
    setCallConfirm(null)
    if (!counterId) return
    // Without a next patient this still moves the current one along.
    emit('ticket:call', specific ? { counterId, ticketNumber: callConfirm.ticket.number } : { counterId }).then(t => {
      if (t?.error) return
      if (t) notify(L('{n} called to {room}', { n: label(t), room }))
      else if (specific) notify(L('Someone else already called that patient'), { type: 'info' })
      else notify(L('Done. Nobody else is waiting for you.'), { type: 'info' })
    })
  }

  const handleRecall = () => { if (counterId && currentTicket) act('ticket:recall', { counterId }, t => L('{n} announced again', { n: label(t) })) }

  const handleSkip = () => {
    if (!counterId || !currentTicket) return
    emit('ticket:skip', { counterId }).then(t => { if (t?.number) notify(L('{n} skipped', { n: label(t) }), undo(t)) })
  }

  const handleComplete = () => {
    if (!counterId || !currentTicket) return
    emit('ticket:complete', { counterId }).then(t => { if (t?.number) notify(L('{n} finished', { n: label(t) }), undo(t)) })
  }

  const handleAdvance = (targetStageId = null) => {
    if (!counterId || !currentTicket) return
    emit('ticket:advance', { counterId, targetStageId }).then(r => {
      if (!r?.ticket) return
      if (r.finished) notify(L('{n} finished', { n: label(r.ticket) }), undo(r.ticket))
      else notify(L('{n} sent to {room}', { n: label(r.ticket), room: roomLabel(r.nextStage.name, lang) }))
    })
  }

  const [sendToOpen, setSendToOpen] = useState(false)

  const handleHold = () => { if (counterId && currentTicket) act('ticket:hold', { counterId }, t => L('{n} is on hold', { n: label(t) })) }

  const handleUnhold = (ticketNumber) => { if (counterId) act('ticket:unhold', { ticketNumber, counterId }, t => L('{n} called to {room}', { n: label(t), room })) }

  // Keyboard shortcuts
  useEffect(() => {
    if (!counterId || tab !== 'queue' || ask || callConfirm || transferModal || noteModal || help.open) return
    const handler = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'n' || e.key === 'N') handleCallNext()
      if (e.key === 'r' || e.key === 'R') handleRecall()
      if (e.key === 's' || e.key === 'S') handleSkip()
      if (e.key === 'c' || e.key === 'C') handleComplete()
      if (e.key === 'h' || e.key === 'H') handleHold()
      if (e.key === 'a' || e.key === 'A') {
        if (hasMultiStage) setSendToOpen(o => !o)
        else handleAdvance()
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  })

  const askDelete = (name, run, extra = '') => setAsk({
    title: L('Delete “{name}”?', { name }),
    body: extra || L('This cannot be undone.'),
    confirm: L('Delete'),
    run,
  })

  const handleTransfer = (toCategoryId) => {
    if (!transferModal) return
    act('ticket:transfer', { ticketNumber: transferModal.number, toCategoryId }, t => L('{n} changed to {name}', { n: label(t), name: categoryLabel(state.categories.find(c => c.id === toCategoryId), lang) }))
    setTransferModal(null)
  }

  const handleTransferToRoom = (toCounterId) => {
    if (!transferModal) return
    act('ticket:transferToRoom', { ticketNumber: transferModal.number, toCounterId, fromCounterId: counterId }, t => L('{n} sent to {room}', { n: label(t), room: roomLabel(state.counters.find(c => c.id === toCounterId)?.name, lang) }))
    setTransferModal(null)
  }

  const handleSaveNote = () => {
    if (!noteModal) return
    act('ticket:note', { ticketNumber: noteModal.number, note: noteText })
    setNoteModal(null)
    setNoteText('')
  }

  const handleAddAnnouncement = () => {
    if (!announcementText.trim()) return
    act('admin:announcement', { text: announcementText.trim(), action: 'add' }, L('Now showing on the TV')).then(r => { if (r?.ok) setAnnouncementText('') })
  }

  const loadAnalytics = async () => {
    const [data, adv, monthly] = await Promise.all([
      emit('admin:analytics', {}),
      emit('admin:advancedAnalytics', {}),
      emit('admin:monthlyAnalytics', {}),
    ])
    const ok = r => r && !r.error
    if (ok(data)) setAnalytics(data)
    if (ok(adv)) setAdvAnalytics(adv)
    if (ok(monthly)) setMonthlyData(monthly)
  }

  // Auto-refresh analytics every 30s when on that tab
  useEffect(() => {
    if (tab !== 'analytics' || !isAdmin) return
    loadAnalytics()
    const i = setInterval(loadAnalytics, 30000)
    return () => clearInterval(i)
  }, [tab])

  const handleExport = async () => {
    const tickets = await emit('admin:export', {})
    if (!Array.isArray(tickets)) return
    const csv = ticketsToCSV(tickets, state.categories)
    downloadCSV(csv)
    notify(L('File downloaded'))
  }

  // Counter selection screen — only block when on queue tab
  if (!counter?.operatorName && tab === 'queue') {
    return (
      <div className="adm">
        <div className="adm-join adm-join--wide">
          <Link to="/" className="adm-back-link">{L('← Back')}</Link>
          <button
            onClick={logout}
            style={{
              position: 'absolute', top: 14, insetInlineEnd: isAdmin ? 14 : 150,
              background: 'transparent', color: 'var(--gray-1)',
              border: '1px solid var(--border)', padding: '6px 12px',
              borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: 'pointer',
            }}
          >
            {L('Sign Out')}
          </button>
          {!isAdmin && (
            <button
              onClick={() => goTo('admin-login')}
              style={{
                position: 'absolute', top: 14, insetInlineEnd: 14,
                background: 'var(--blue-dim)', color: 'var(--blue)',
                border: '1px solid var(--border)', padding: '6px 12px',
                borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: 'pointer',
              }}
            >
              {L('Unlock Admin')}
            </button>
          )}
          <h1 className="adm-join-title">{L('Select Counter')}</h1>
          <p className="adm-join-sub">{L('1. Choose the room you are working in. 2. Type your name. 3. Press Join.')}</p>

          <div className="adm-join-counters">
            {state.counters.map(c => (
              <div key={c.id} className={`adm-join-counter ${counterId === c.id ? 'active' : ''} ${c.operatorName ? 'taken' : ''}`}>
                <button className="ajc-main" onClick={() => { setCounterId(c.id); if (c.operatorName) setOperatorName(c.operatorName) }}>
                  {renameId === c.id ? (
                    <input className="ajc-rename" value={renameName} onChange={e => setRenameName(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') { act('counter:update', { counterId: c.id, name: renameName }); setRenameId(null) } }}
                      onClick={e => e.stopPropagation()} autoFocus />
                  ) : (
                    <span className="ajc-name">{roomLabel(c.name, lang)}</span>
                  )}
                  <span className="ajc-op">{c.operatorName ? L('{name} is working here', { name: c.operatorName }) : L('Free')}</span>
                </button>
                {isAdmin && <button className="ajc-rename-btn" onClick={(e) => { e.stopPropagation(); setRenameId(renameId === c.id ? null : c.id); setRenameName(c.name) }}
                  title={L('Rename counter')}>
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M7 2l3 3-6 6H1V8z"/></svg>
                </button>}
              </div>
            ))}
            {isAdmin && <button
              className="adm-join-counter adm-join-add"
              onClick={() => act('counter:add', {}, L('Counter added. Give it a name.'))}
            >
              {L('+ Add Counter')}
            </button>}
          </div>

          {counterId && (
            <motion.div className="adm-join-form" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
              <input
                className="adm-input"
                type="text"
                placeholder={L('Your name…')}
                aria-label={L('Your name…')}
                maxLength={80}
                value={operatorName}
                onChange={e => setOperatorName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleJoin()}
                autoFocus
              />
              <button className="adm-join-btn" onClick={handleJoin} disabled={!operatorName.trim()}>
                {L('Join')}
              </button>
            </motion.div>
          )}
        </div>
      </div>
    )
  }

  const NAV_ITEMS = [
    { id: 'queue', name: 'Queue', adminOnly: false, icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M2 4h12M2 8h12M2 12h8"/></svg> },
    { id: 'analytics', name: 'Analytics', adminOnly: true, icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M2 13V3M2 13h12M5 10V7M8 10V5M11 10V8"/></svg> },
    { id: 'announce', name: 'Announcements', adminOnly: true, icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M3 6v4l8 3V3l-8 3zM3 6H2v4h1"/></svg> },
    { id: 'categories', name: 'Clinic Setup', adminOnly: true, icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/></svg> },
    { id: 'audit', name: 'Activity', adminOnly: true, icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="8" cy="8" r="6"/><path d="M8 5v3l2 2"/></svg> },
    { id: 'settings', name: 'Settings', adminOnly: true, icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="8" cy="8" r="2"/><path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3l1.4 1.4M11.6 11.6L13 13M3 13l1.4-1.4M11.6 4.4L13 3"/></svg> },
  ]

  return (
    <div className="adm">
      {/* Sidebar */}
      <aside className="adm-sidenav">
        <div className="adm-sidenav-head">
          <Link to="/" className="adm-sidenav-back" title={L('Home')}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M10 3L5 8l5 5"/></svg>
          </Link>
          <div className="adm-sidenav-counter">
            <span className="adm-sidenav-counter-name">{roomLabel(counter?.name, lang) || L('Admin')}</span>
            <span className="adm-sidenav-counter-op">{counter?.operatorName || L('Not joined')}</span>
          </div>
        </div>

        <div className="adm-sidenav-list">
          <div className="adm-sidenav-section">{L('Operations')}</div>
          {NAV_ITEMS.filter(item => !item.adminOnly || isAdmin).map(item => (
            <button
              key={item.id}
              className={`adm-sidenav-item ${tab === item.id ? 'adm-sidenav-item--active' : ''}`}
              onClick={() => goTo(item.id)}
              aria-current={tab === item.id ? 'page' : undefined}
            >
              <span className="adm-sidenav-icon">{item.icon}</span>
              <span>{L(item.name)}</span>
            </button>
          ))}
        </div>

        <div className="adm-sidenav-foot">
          <button className="adm-leave" onClick={help.show}>{L('? Help')}</button>
          {!isAdmin && (
            <button
              className="adm-leave"
              onClick={() => goTo('admin-login')}
              style={{ background: 'var(--blue-dim)', color: 'var(--blue)' }}
            >
              {L('Unlock Admin')}
            </button>
          )}
          <button className="adm-leave" onClick={logout}>
            {L('Sign Out')}
          </button>
          {counter && (
            <button
              className={`adm-toggle ${counter.status === 'closed' ? 'adm-toggle--off' : ''}`}
              onClick={() => act('counter:toggle', { counterId }, counter.status === 'open' ? L('Counter closed') : L('Counter open'))}
              style={{ justifyContent: 'center' }}
            >
              <span className="adm-toggle-dot" />
              {counter.status === 'open' ? L('Counter Open') : L('Counter Closed')}
            </button>
          )}
          {counter && (
            <button
              className="adm-leave"
              onClick={() => {
                act('counter:leave', { counterId }, L('You left {room}', { room }))
                setCounterId(null)
                setOperatorName('')
              }}
            >
              {L('Leave Counter')}
            </button>
          )}
        </div>
      </aside>

      {/* Main content */}
      <div className="adm-shell">
      <div className="adm-body">
        {isAdmin && VALID_SECTIONS[tab] && (
          <nav className="adm-subtabs">
            {VALID_SECTIONS[tab].map(id => (
              <button key={id} className={`adm-subtab ${section === id ? 'adm-subtab--active' : ''}`}
                aria-current={section === id ? 'page' : undefined}
                onClick={() => goTo(tab, id)}>{L(SECTION_NAMES[id])}</button>
            ))}
          </nav>
        )}
        {isAdmin && SECTION_HEADS[section] && <PageHead title={SECTION_HEADS[section][0]} text={SECTION_HEADS[section][1]} />}
        {/* Admin login prompt */}
        {!isAdmin && tab !== 'queue' && (
          <div className="adm-admin-login">
            <div className="adm-admin-login-card">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--blue)" strokeWidth="1.5" style={{ marginBottom: 12 }}>
                <rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0110 0v4"/>
              </svg>
              <h3>{L('Admin Access')}</h3>
              <p>{L('Enter the admin password to access settings, analytics, and management tools.')}</p>
              <input
                className="adm-input"
                type="password"
                placeholder={L('Admin password…')}
                aria-label={L('Password')}
                autoComplete="current-password"
                value={adminPwInput}
                onChange={e => { setAdminPwInput(e.target.value); setAdminPwError('') }}
                onKeyDown={e => e.key === 'Enter' && handleAdminLogin()}
                autoFocus
              />
              {adminPwError && <span className="adm-admin-login-err" role="alert">{adminPwError}</span>}
              <div className="adm-admin-login-btns">
                <button className="adm-act" onClick={() => goTo('queue')}>{L('Cancel')}</button>
                <button className="adm-join-btn" onClick={handleAdminLogin}>{L('Login')}</button>
              </div>
            </div>
          </div>
        )}
        {/* QUEUE TAB */}
        {tab === 'queue' && (
          <div className="adm-queue">
            <div className="adm-main">
              {counter.status === 'closed' ? (
                <NowCard tone="warn" title={L('Your counter is closed')} text={L('Patients cannot be called here until you open it.')}>
                  <button onClick={() => act('counter:toggle', { counterId }, L('Counter open'))}>{L('Open counter')}</button>
                </NowCard>
              ) : currentTicket ? (
                <NowCard title={L('{n} is with you', { n: label(currentTicket) })}
                  text={hasMultiStage ? L('When you finish, press Send To… and choose the next room.') : L('When you finish, press Complete.')} />
              ) : peekNextTicket() ? (
                <NowCard title={L('Next patient: {n}', { n: label(peekNextTicket()) })} text={L('Press Call Next when you are ready.')} />
              ) : (
                <NowCard tone="calm" title={L('Nobody is waiting for you')} text={L('New patients appear here by themselves. You do not need to refresh.')} />
              )}

              {/* Status */}
              <div className="adm-stats">
                <div className="adm-stat adm-stat--current">
                  <span className="adm-stat-label">{L('Serving')}</span>
                  <span className="adm-stat-num">{currentTicket ? (currentTicket.displayNumber || padNumber(currentTicket.number)) : '—'}</span>
                  {currentTicket && (
                    <span className="adm-stat-cat" style={{ color: ink(currentTicketCategory?.color) }}>
                      {categoryLabel(currentTicketCategory, lang)}
                    </span>
                  )}
                  {hasMultiStage && currentStageObj && (
                    <span className="adm-stage-badge">
                      {L('Stage {i}/{n}: {name}', { i: currentStageIdx + 1, n: currentStages.length, name: roomLabel(currentStageObj.name, lang) })}
                    </span>
                  )}
                </div>
                <div className="adm-stat">
                  <span className="adm-stat-label">{L('Waiting')}</span>
                  <span className="adm-stat-num adm-stat-num--dim">{waiting.length}</span>
                </div>
                <div className="adm-stat">
                  <span className="adm-stat-label">{L('Served')}</span>
                  <span className="adm-stat-num adm-stat-num--dim">{served.length}</span>
                </div>
              </div>

              {/* Actions */}
              <motion.button className="adm-next" onClick={handleCallNext} whileTap={{ scale: 0.97 }}
                disabled={counter.status === 'closed'}>
                {L('Call Next')}<kbd>N</kbd>
              </motion.button>

              <div className="adm-actions">
                <button className="adm-act" onClick={handleRecall} disabled={!currentTicket}>
                  <span className="adm-act-text">{L('Recall')}<small>{L('Say the number again')}</small></span><kbd>R</kbd>
                </button>
                {hasMultiStage ? (
                  <div className="adm-sendto-wrap">
                    <button className="adm-act adm-act--advance"
                      onClick={() => setSendToOpen(o => !o)}
                      disabled={!currentTicket}>
                      <span className="adm-act-text">{L('Send To…')}<small>{L('Next room, or finish')}</small></span><kbd>A</kbd>
                    </button>
                    {sendToOpen && currentTicket && (
                      <div className="adm-sendto-pop">
                        <div className="adm-sendto-label">{L('Route patient to:')}</div>
                        {currentStages.map((stage, idx) => (
                          <button
                            key={stage.id}
                            className={`adm-sendto-item ${idx === currentStageIdx ? 'adm-sendto-item--current' : ''}`}
                            onClick={() => { handleAdvance(stage.id); setSendToOpen(false) }}
                          >
                            <span className="adm-sendto-num">{idx + 1}</span>
                            <span className="adm-sendto-name">{roomLabel(stage.name, lang)}</span>
                            {idx === currentStageIdx && <span className="adm-sendto-tag">{L('again')}</span>}
                          </button>
                        ))}
                        <div className="adm-sendto-divider" />
                        <button className="adm-sendto-item adm-sendto-item--finish"
                          onClick={() => { handleComplete(); setSendToOpen(false) }}>
                          {L('✓ Finish (patient done)')}
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <button className="adm-act" onClick={handleComplete} disabled={!currentTicket}>
                    <span className="adm-act-text">{L('Complete')}<small>{L('Visit is over')}</small></span><kbd>C</kbd>
                  </button>
                )}
                <button className="adm-act" onClick={handleSkip} disabled={!currentTicket}>
                  <span className="adm-act-text">{L('Skip')}<small>{L('Patient did not come')}</small></span><kbd>S</kbd>
                </button>
                <button className="adm-act" onClick={handleHold} disabled={!currentTicket}>
                  <span className="adm-act-text">{L('Hold')}<small>{L('Keep aside for now')}</small></span><kbd>H</kbd>
                </button>
              </div>

              {/* Patient name (stored in the notes field — single text per
                  ticket, repurposed as patient name in the UI). Shows up on
                  the Display so other counters can verify. */}
              {currentTicket && (
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4 }}>
                  <input
                    className="adm-input"
                    type="text"
                    placeholder={L('Patient name (optional)')}
                    defaultValue={currentTicket.notes || ''}
                    key={`name-${currentTicket.number}`}
                    aria-label={L('Patient name (optional)')}
                    autoComplete="off"
                    maxLength={200}
                    onBlur={e => {
                      const val = e.target.value.trim()
                      if (val !== (currentTicket.notes || '')) {
                        act('ticket:note', { ticketNumber: currentTicket.number, note: val }, L('Name saved'))
                      }
                    }}
                    onKeyDown={e => { if (e.key === 'Enter') e.target.blur() }}
                    style={{ flex: 1 }}
                  />
                </div>
              )}

              {/* Current ticket actions */}
              {currentTicket && (
                <div className="adm-ticket-actions">
                  <button className="adm-act adm-act--sm" onClick={() => setTransferModal(currentTicket)}>
                    <span className="adm-act-text">{L('Transfer')}<small>{L('Straight to another room')}</small></span>
                  </button>
                </div>
              )}

              {/* Held tickets */}
              {heldTickets.length > 0 && (
                <div className="adm-held">
                  <div className="adm-held-label">{L('On Hold ({n})', { n: heldTickets.length })}</div>
                  {heldTickets.map(t => {
                    const cat = state.categories.find(c => c.id === t.categoryId)
                    return (
                      <div key={t.number} className="adm-held-row">
                        <span className="adm-held-num">{(t.displayNumber || padNumber(t.number))}</span>
                        <span className="adm-held-cat" style={{ color: ink(cat?.color) }}>{categoryLabel(cat, lang)}</span>
                        {t.notes && <span className="adm-held-note" title={t.notes}>📝</span>}
                        <button className="adm-held-resume" onClick={() => handleUnhold(t.number)}>{L('Resume')}</button>
                      </div>
                    )
                  })}
                </div>
              )}

            </div>

            {/* Waiting list sidebar — clickable so the operator can pick
                a specific patient instead of the next-in-queue (e.g. an
                eye-drops patient that OPD is now ready for). */}
            <div className="adm-sidebar">
              <h3 className="adm-sidebar-title">{L('Waiting ({n})', { n: waiting.length })}</h3>
              <div className="adm-sidebar-list">
                {waiting.sort((a, b) => a.createdAt - b.createdAt).map(t => {
                  const cat = state.categories.find(c => c.id === t.categoryId)
                  const stage = cat?.stages?.[t.currentStage || 0]
                  const waitMs = Date.now() - (t.createdAt || Date.now())
                  const waitMin = Math.floor(waitMs / 60000)
                  const waitText = waitMin < 1 ? L('<1m') : waitMin < 60
                    ? L('{n}m', { n: waitMin })
                    : L('{h}h {m}m', { h: Math.floor(waitMin / 60), m: waitMin % 60 })
                  return (
                    <button
                      key={t.number}
                      className="adm-wait-row adm-wait-row--clickable"
                      onClick={() => handleCallSpecific(t)}
                      disabled={!counterId || counter?.status === 'closed'}
                      title={counterId ? L('Call {n} to {counter}', { n: t.displayNumber || padNumber(t.number), counter: counter?.name }) : L('Join a counter to call a patient')}
                    >
                      <span className="adm-wait-num">{(t.displayNumber || padNumber(t.number))}</span>
                      <span className="adm-wait-who">
                        {t.notes && <span className="adm-wait-name">{t.notes}</span>}
                        <span className="adm-wait-cat" style={{ color: ink(cat?.color) }}>{categoryLabel(cat, lang)}</span>
                      </span>
                      {stage && <span className="adm-wait-stage">{roomLabel(stage.name, lang)}</span>}
                      <span className="adm-wait-time" style={{ color: waitMin >= 15 ? 'var(--red)' : waitMin >= 5 ? 'var(--amber)' : undefined }}>
                        {waitText}
                      </span>
                    </button>
                  )
                })}
                {waiting.length === 0 && <p className="adm-empty">{L('No one waiting')}</p>}
              </div>

              <h3 className="adm-sidebar-title" style={{ marginTop: 20 }}>{L('History')}</h3>
              <div className="adm-sidebar-list">
                {served.sort((a, b) => b.completedAt - a.completedAt).slice(0, 20).map(t => {
                  const cat = state.categories.find(c => c.id === t.categoryId)
                  const stage = cat?.stages?.[t.currentStage || 0]
                  return (
                    <div key={t.number} className="adm-wait-row" style={{ gap: 6 }}>
                      <span className="adm-wait-num">{(t.displayNumber || padNumber(t.number))}</span>
                      {t.notes && <span style={{ fontSize: 12, color: 'var(--gray-1)', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.notes}</span>}
                      {!t.notes && stage && <span className="adm-wait-stage" style={{ flex: 1 }}>{roomLabel(stage.name, lang)}</span>}
                      <span className="adm-wait-time">{formatTime(t.completedAt)}</span>
                      <button
                        className="adm-held-resume"
                        onClick={() => act('ticket:restore', { ticketNumber: t.number }, L('{n} is waiting again', { n: label(t) }))}
                        title={L('Bring back to waiting queue')}
                      >
                        ↺
                      </button>
                    </div>
                  )
                })}
                {served.length === 0 && <p className="adm-empty">{L('No history yet')}</p>}
              </div>
            </div>
          </div>
        )}

        {/* ANALYTICS TAB */}
        {isAdmin && tab === 'analytics' && (
          <>
          <PageHead title="Analytics" text="How busy the clinic is today, this week and this month." />
          <div className="adm-analytics">
            {analytics ? (
              <>
                <div className="adm-ana-grid">
                  <div className="adm-ana-card"><span className="adm-ana-val">{analytics.totalServed}</span><span className="adm-ana-label">{L('Served')}</span></div>
                  <div className="adm-ana-card"><span className="adm-ana-val">{analytics.totalWaiting}</span><span className="adm-ana-label">{L('Waiting')}</span></div>
                  <div className="adm-ana-card"><span className="adm-ana-val">{analytics.totalSkipped}</span><span className="adm-ana-label">{L('Skipped')}</span></div>
                  <div className="adm-ana-card"><span className="adm-ana-val">{analytics.avgWaitTime}s</span><span className="adm-ana-label">{L('Avg Wait')}</span></div>
                  <div className="adm-ana-card"><span className="adm-ana-val">{analytics.avgServiceTime}s</span><span className="adm-ana-label">{L('Avg Service')}</span></div>
                  <div className="adm-ana-card"><span className="adm-ana-val">{analytics.totalIssued}</span><span className="adm-ana-label">{L('Issued')}</span></div>
                </div>

                <div className="adm-ana-2col">
                  <div className="adm-ana-section">
                    <h3>{L('Peak Hours')}</h3>
                    <div className="adm-ana-chart">
                      {analytics.hourCounts.map((count, h) => (
                        <div key={h} className="adm-ana-bar-wrap">
                          <div className="adm-ana-bar" style={{ height: `${Math.max(2, (count / Math.max(1, ...analytics.hourCounts)) * 100)}%` }} />
                          <span className="adm-ana-bar-label">{h}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="adm-ana-section">
                    <h3>{L('By Category')}</h3>
                    <div className="adm-ana-cats">
                      {Object.entries(analytics.categoryBreakdown).map(([catId, count]) => {
                        const cat = state.categories.find(c => c.id === catId)
                        return (
                          <div key={catId} className="adm-ana-cat-row">
                            <span className="adm-ana-cat-dot" style={{ background: cat?.color }} />
                            <span className="adm-ana-cat-name">{cat?.name || catId}</span>
                            <span className="adm-ana-cat-count">{count}</span>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                </div>

                {advAnalytics && (
                  <div className="adm-ana-2col">
                    <div className="adm-ana-section">
                      <h3>{L('Weekly Trend')}</h3>
                      <div className="adm-ana-chart">
                        {advAnalytics.weeklyTrends.map((d, i) => (
                          <div key={i} className="adm-ana-bar-wrap">
                            <div className="adm-ana-bar" style={{ height: `${Math.max(2, (d.served / Math.max(1, ...advAnalytics.weeklyTrends.map(x => x.served))) * 100)}%` }} />
                            <span className="adm-ana-bar-label">{d.dayName}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="adm-ana-section">
                      <h3>{L('Busiest Day of Week')}</h3>
                      <div className="adm-ana-chart">
                        {advAnalytics.dayOfWeekCounts.map((count, i) => (
                          <div key={i} className="adm-ana-bar-wrap">
                            <div className="adm-ana-bar" style={{ height: `${Math.max(2, (count / Math.max(1, ...advAnalytics.dayOfWeekCounts)) * 100)}%`, background: 'var(--green)' }} />
                            <span className="adm-ana-bar-label">{advAnalytics.dayNames[i]}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {advAnalytics && (
                  <div className="adm-ana-2col">
                    <div className="adm-ana-section">
                      <h3>{L('Operator Performance')}</h3>
                      <div className="adm-ana-cats">
                        {Object.entries(advAnalytics.operatorStats).map(([name, stats]) => (
                          <div key={name} className="adm-ana-cat-row">
                            <span className="adm-ana-cat-dot" style={{ background: 'var(--blue)' }} />
                            <span className="adm-ana-cat-name">{name} <span style={{ color: 'var(--gray-3)', fontSize: 12 }}>({stats.counterName})</span></span>
                            <span className="adm-ana-cat-count">{stats.totalServed} · {stats.avgServiceTime}s</span>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="adm-ana-section">
                      <h3>{L('Service Time by Category')}</h3>
                      <div className="adm-ana-cats">
                        {Object.values(advAnalytics.categoryServiceTimes).map(cat => (
                          <div key={cat.name} className="adm-ana-cat-row">
                            <span className="adm-ana-cat-dot" style={{ background: cat.color }} />
                            <span className="adm-ana-cat-name">{cat.name}</span>
                            <span className="adm-ana-cat-count">{cat.totalServed} · {cat.avgServiceTime}s</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {monthlyData && (
                  <div className="adm-ana-2col">
                    <div className="adm-ana-section">
                      <h3>{L('Monthly Trend (30 days)')}</h3>
                      <div className="adm-ana-chart" style={{ height: 80 }}>
                        {monthlyData.monthlyTrends.map((d, i) => (
                          <div key={i} className="adm-ana-bar-wrap" title={`${d.date}: ${d.served} served`}>
                            <div className="adm-ana-bar" style={{ height: `${Math.max(2, (d.served / Math.max(1, ...monthlyData.monthlyTrends.map(x => x.served))) * 100)}%`, background: 'var(--blue)' }} />
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="adm-ana-section">
                      <h3>{L('Wait Time Distribution')}</h3>
                      <div className="adm-ana-chart" style={{ height: 80 }}>
                        {monthlyData.waitHistogram.buckets.map((count, i) => (
                          <div key={i} className="adm-ana-bar-wrap">
                            <div className="adm-ana-bar" style={{ height: `${Math.max(2, (count / Math.max(1, ...monthlyData.waitHistogram.buckets)) * 100)}%`, background: 'var(--amber)' }} />
                            <span className="adm-ana-bar-label">{monthlyData.waitHistogram.labels[i]}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                <div style={{ display: 'flex', gap: 8, marginTop: 16, flexWrap: 'wrap' }}>
                  <button className="adm-act" onClick={loadAnalytics}>{L('Refresh')}</button>
                  <button className="adm-act" onClick={handleExport}>{L('Export CSV')}</button>
                  <button className="adm-act" onClick={() => {
                    const content = document.querySelector('.adm-analytics')
                    if (!content) return
                    // Escape user-controlled strings (operator/category names) before inlining into HTML.
                    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
                    const win = window.open('', '_blank')
                    if (!win) { notify(L('Allow pop-ups for this site to print the report'), { type: 'error' }); return }
                    win.document.write(`<html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${L('Queue Report')}</title><style>
                      body{font-family:system-ui;padding:40px;color:#333}
                      h2{margin:0 0 20px;font-size:24px}
                      h3{margin:20px 0 8px;font-size:14px;color:#666}
                      .card{display:inline-block;padding:12px 20px;margin:4px;border:1px solid #ddd;border-radius:8px;text-align:center}
                      .val{font-size:24px;font-weight:700;display:block}
                      .lbl{font-size:10px;color:#888;text-transform:uppercase}
                      .row{padding:6px 0;border-bottom:1px solid #eee;display:flex;justify-content:space-between}
                      @media print{body{padding:20px}}
                    </style></head><body>
                    <h2>${L('Queue Report')} — ${esc(new Date().toLocaleDateString(locale()))}</h2>
                    <div class="card"><span class="val">${analytics.totalServed}</span><span class="lbl">${L('Served')}</span></div>
                    <div class="card"><span class="val">${analytics.totalWaiting}</span><span class="lbl">${L('Waiting')}</span></div>
                    <div class="card"><span class="val">${analytics.avgWaitTime}s</span><span class="lbl">${L('Avg Wait')}</span></div>
                    <div class="card"><span class="val">${analytics.avgServiceTime}s</span><span class="lbl">${L('Avg Service')}</span></div>
                    ${advAnalytics ? `
                    <h3>${L('Operator Performance')}</h3>
                    ${Object.entries(advAnalytics.operatorStats).map(([n,s]) => `<div class="row"><span>${esc(n)} (${esc(s.counterName)})</span><span>${s.totalServed} served · ${s.avgServiceTime}s avg</span></div>`).join('')}
                    <h3>${L('Service Time by Category')}</h3>
                    ${Object.values(advAnalytics.categoryServiceTimes).map(c => `<div class="row"><span>${esc(c.name)}</span><span>${c.totalServed} served · ${c.avgServiceTime}s avg</span></div>`).join('')}
                    ` : ''}
                    </body></html>`)
                    win.document.close()
                    setTimeout(() => win.print(), 500)
                  }}>{L('Print Report / PDF')}</button>
                </div>
              </>
            ) : (
              <p className="adm-empty">{L('Loading analytics…')}</p>
            )}
          </div>
          </>
        )}

        {/* ANNOUNCEMENTS TAB */}
        {isAdmin && tab === 'announce' && (
          <>
          <PageHead title="Announcements" text="Messages that scroll across the top of the TV, for example closing times." />
          <div className="adm-announce">
            <div className="adm-announce-form">
              <input
                className="adm-input"
                type="text"
                placeholder={L('Type announcement…')} aria-label={L('Type announcement…')}
                value={announcementText}
                onChange={e => setAnnouncementText(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleAddAnnouncement()}
              />
              <button className="adm-join-btn" onClick={handleAddAnnouncement}>{L('Add')}</button>
            </div>
            <div className="adm-announce-list">
              {state.announcements.map((a, i) => (
                <div key={i} className="adm-announce-item">
                  <span>{a}</span>
                  <button className="adm-announce-rm" aria-label={`${L('Delete')} ${a}`}
                    onClick={() => askDelete(a, () => act('admin:announcement', { text: a, action: 'remove' }, L('Removed from the TV')))}>×</button>
                </div>
              ))}
              {state.announcements.length === 0 && <Empty title="No messages yet" text="Type a message above and press Add. It appears on the TV straight away." />}
            </div>
          </div>
          </>
        )}

        {/* CATEGORIES TAB */}
        {isAdmin && tab === 'categories' && (
          <div className="adm-settings">
            {showSection('services') && (
            <div className="adm-set-section">
              <div className="adm-cat-list">
                {state.categories.map(cat => (
                  <div key={cat.id} className="adm-cat-card">
                    <div className="adm-cat-row">
                      <span className="adm-cat-dot" style={{ background: cat.color }} />
                      <DraftField className="adm-cat-prefix" value={cat.prefix || ''} maxLength={3}
                        onSave={prefix => act('category:update', { id: cat.id, prefix: prefix.toUpperCase() })}
                        title={L('Ticket prefix')} aria-label={L('Ticket prefix')} placeholder="—" />
                      <DraftField className="adm-input adm-cat-edit" value={cat.name} maxLength={80} aria-label={L('Visit type name')}
                        onSave={name => { if (name) act('category:update', { id: cat.id, name }) }} />
                      <DraftField className="adm-input adm-cat-edit" dir="rtl" lang="ar" value={cat.nameAr || ''} maxLength={80}
                        placeholder={L('Arabic name')} aria-label={L('Arabic name')} onSave={nameAr => act('category:update', { id: cat.id, nameAr })} />
                      <input type="color" value={cat.color} className="adm-cat-color" aria-label={L('Color')}
                        onChange={e => act('category:update', { id: cat.id, color: e.target.value })} />
                      <button className="adm-cat-rm" aria-label={`${L('Delete')} ${cat.name}`}
                        onClick={() => askDelete(cat.name, () => act('category:remove', { id: cat.id }, L('Deleted')))}>×</button>
                    </div>
                    {/* Stage editor */}
                    <div className="adm-stages">
                      <div className="adm-stages-label">{L('Steps of this visit, in order')}</div>
                      <div className="adm-stages-row">
                        {(cat.stages || []).map((stage, idx) => (
                          <div key={stage.id} className="adm-stage-item">
                            <span className="adm-stage-num">{idx + 1}</span>
                            <DraftField className="adm-stage-input" value={stage.name} maxLength={80} aria-label={L('Step name')}
                              onSave={name => act('category:update', {
                                id: cat.id, stages: cat.stages.map((st, i) => (i === idx ? { ...st, name: name || st.name } : st)),
                              })} />
                            <button className="adm-stage-rm" aria-label={`${L('Delete')} ${stage.name}`}
                              onClick={() => askDelete(stage.name,
                                () => act('category:update', { id: cat.id, stages: cat.stages.filter((_, i) => i !== idx) }),
                                state.tickets.some(t => t.categoryId === cat.id && ['waiting', 'serving', 'held'].includes(t.status) && (t.currentStage || 0) >= idx)
                                  ? L('Patients in later stages will move to a different step.') : '')}>×</button>
                          </div>
                        ))}
                        <button className="adm-stage-add"
                          onClick={() => {
                            const newStage = { id: `stage-${Date.now()}`, name: L('New step') }
                            act('category:update', { id: cat.id, stages: [...(cat.stages || []), newStage] })
                          }}>{L('+ Add step')}</button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            )}

            {showSection('services') && (
            <div className="adm-set-section">
              <h3>{L('Add a visit type')}</h3>
              <div className="adm-announce-form">
                <input className="adm-input" placeholder={L('Visit type name')} aria-label={L('Visit type name')} value={newCatName}
                  onChange={e => setNewCatName(e.target.value)} />
                <input className="adm-input" dir="rtl" lang="ar" placeholder={L('Arabic name')} aria-label={L('Arabic name')} value={newCatNameAr}
                  onChange={e => setNewCatNameAr(e.target.value)} />
                <input type="color" aria-label={L('Color')} value={newCatColor} onChange={e => setNewCatColor(e.target.value)}
                  style={{ width: 40, height: 38, border: 'none', borderRadius: 8, cursor: 'pointer' }} />
                <button className="adm-join-btn" onClick={() => {
                  if (newCatName.trim()) {
                    // A visit type without steps could never be called, so start from the usual ones.
                    act('category:add', { name: newCatName.trim(), nameAr: newCatNameAr.trim(), color: newCatColor, stages: state.categories[0]?.stages || [] }, L('Visit type added'))
                    setNewCatName('')
                    setNewCatNameAr('')
                  }
                }}>{L('Add')}</button>
              </div>
            </div>
            )}

            {showSection('counters') && (
            <div className="adm-set-section">
              <div className="adm-cnt-grid">
                {state.counters.map(c => (
                  <div key={c.id} className="adm-cnt">
                    <div className="adm-cnt-top">
                      <DraftField className="adm-input" value={c.name} maxLength={80} aria-label={L('Counter name')}
                        onSave={name => { if (name) act('counter:update', { counterId: c.id, name }) }} />
                      <button className={`adm-cat-status ${c.status}`} title={L('Open or close this counter')}
                        onClick={() => act('counter:toggle', { counterId: c.id }, c.status === 'open' ? L('Counter closed') : L('Counter open'))}>{L(c.status)}</button>
                      {state.counters.length > 1 && (
                        <button className="adm-cat-rm" aria-label={`${L('Delete')} ${c.name}`}
                          onClick={() => askDelete(c.name, () => act('counter:delete', { counterId: c.id }, L('Deleted')), c.currentTicket ? L('A patient being served here will go back to waiting.') : '')}>×</button>
                      )}
                    </div>
                    <p className="sg-hint">{c.operatorName ? L('{name} is working here', { name: c.operatorName }) : L('Nobody has joined')}</p>
                    <span className="sg-label">{L('Steps done here')} <span className="sg-label-hint">{c.stageIds?.length ? '' : L('(all)')}</span></span>
                    <div className="adm-set-options">
                      {allStages.map(st => {
                        const on = c.stageIds?.includes(st.id)
                        return (
                          <button key={st.id} aria-pressed={on} className={`adm-set-opt ${on ? 'adm-set-opt--active' : ''}`}
                            onClick={() => act('counter:update', { counterId: c.id, stageIds: on ? c.stageIds.filter(x => x !== st.id) : [...(c.stageIds || []), st.id] })}>
                            {roomLabel(st.name, lang)}
                          </button>
                        )
                      })}
                    </div>
                    <span className="sg-label">{L('Visit types')} <span className="sg-label-hint">{c.categoryIds?.length ? '' : L('(all)')}</span></span>
                    <div className="adm-set-options">
                      {state.categories.map(cat => {
                        const on = c.categoryIds?.includes(cat.id)
                        return (
                          <button key={cat.id} aria-pressed={on} className={`adm-set-opt ${on ? 'adm-set-opt--active' : ''}`}
                            onClick={() => act('counter:update', { counterId: c.id, categoryIds: on ? c.categoryIds.filter(x => x !== cat.id) : [...(c.categoryIds || []), cat.id] })}>
                            {categoryLabel(cat, lang)}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
              <button className="adm-act" style={{ marginTop: 8 }} onClick={() => act('counter:add', {}, L('Counter added. Give it a name.'))}>{L('+ Add Counter')}</button>
            </div>
            )}

            {/* Branches */}
            {showSection('branches') && (
            <div className="adm-set-section">
              <div className="adm-cat-list">
                {state.branches.map(b => (
                  <div key={b.id} className="adm-cat-row">
                    <span className="adm-cat-name">{b.name}</span>
                    {state.activeBranch === b.id && <span className="adm-cat-active">{L('Active')}</span>}
                    {state.activeBranch !== b.id && (
                      <button className="adm-held-resume" onClick={() => act('branch:switch', { branchId: b.id })}>{L('Switch')}</button>
                    )}
                    {state.branches.length > 1 && state.activeBranch !== b.id && (
                      <button className="adm-cat-rm" aria-label={`${L('Delete')} ${b.name}`}
                        onClick={() => askDelete(b.name, () => act('branch:remove', { branchId: b.id }, L('Deleted')))}>×</button>
                    )}
                  </div>
                ))}
              </div>
              <div className="adm-announce-form" style={{ marginTop: 8 }}>
                <input className="adm-input" placeholder={L('Branch name')} aria-label={L('Branch name')}
                  value={newBranchName} onChange={e => setNewBranchName(e.target.value)} />
                <button className="adm-join-btn" onClick={() => {
                  if (newBranchName.trim()) { act('branch:add', { name: newBranchName.trim() }, L('Branch added')); setNewBranchName('') }
                }}>{L('Add')}</button>
              </div>
            </div>
            )}

            {/* Webhooks */}
            {showSection('webhooks') && (
            <div className="adm-set-section">
              <div className="adm-cat-list">
                {(state.webhooks || []).map(wh => (
                  <div key={wh.id} className="adm-cat-row">
                    <span className="adm-cat-name" style={{ fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis' }}>{wh.url}</span>
                    <button className="adm-cat-rm" aria-label={`${L('Delete')} ${wh.url}`}
                      onClick={() => askDelete(wh.url, () => act('webhook:remove', { id: wh.id }, L('Deleted')))}>×</button>
                  </div>
                ))}
              </div>
              <div className="adm-announce-form" style={{ marginTop: 8 }}>
                <input className="adm-input" type="url" aria-label={L('Webhook address')} placeholder="https://example.com/webhook" value={webhookUrl}
                  onChange={e => setWebhookUrl(e.target.value)} />
                <button className="adm-join-btn" onClick={() => {
                  if (webhookUrl.trim()) { act('webhook:add', { url: webhookUrl.trim() }, L('Connection added')).then(r => { if (r?.id) setWebhookUrl('') }) }
                }}>{L('Add')}</button>
              </div>
            </div>
            )}
          </div>
        )}

        {/* AUDIT TAB */}
        {isAdmin && tab === 'audit' && (
          <div className="adm-settings">
            {showSection('log') && (
            <div className="adm-set-section">
              <div className="adm-audit-list">
                {(state.auditLog || []).slice(0, 100).map((entry, i) => (
                  <div key={i} className="adm-audit-row">
                    <span className="adm-audit-time">{new Date(entry.timestamp).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                    <span className="adm-audit-action">{actionName(entry.action)}</span>
                    <span className="adm-audit-actor">{entry.actor}</span>
                    <span className="adm-audit-details">{entry.details}</span>
                  </div>
                ))}
                {(!state.auditLog || state.auditLog.length === 0) && <Empty title="Nothing has happened yet" />}
              </div>
            </div>
            )}

            {showSection('shifts') && (
            <div className="adm-set-section">
              <div className="adm-audit-list">
                {(state.shifts || []).slice(-30).reverse().map((s, i) => (
                  <div key={i} className="adm-audit-row">
                    <span className="adm-audit-actor">{s.operatorName}</span>
                    <span className="adm-audit-details">
                      {L('In: {time}', { time: new Date(s.clockIn).toLocaleString(locale()) })}
                      {s.clockOut ? L(' — Out: {time}', { time: new Date(s.clockOut).toLocaleString(locale()) }) : L(' (active)')}
                    </span>
                  </div>
                ))}
                {(!state.shifts || state.shifts.length === 0) && <Empty title="No shifts yet" text="A shift starts when a staff member joins a room." />}
              </div>
            </div>
            )}

            {/* Access Control — admin password is hardcoded client-side. */}
            {showSection('access') && (
            <div className="adm-set-section">
              <div className="adm-ways">
                {WAYS_IN.map(([who, env, can, lasts]) => (
                  <div key={env} className="adm-way">
                    <strong>{L(who)}</strong>
                    <p>{L(can)}</p>
                    <p>{L('Stays signed in')}: {L(lasts)}</p>
                    <code>{env}</code>
                  </div>
                ))}
              </div>
              <p className="adm-set-hint">{L('To change a password, change its value on the server (Render, Environment). Everyone using the old one is signed out.')}</p>
            </div>
            )}
          </div>
        )}

        {/* SETTINGS TAB */}
        {isAdmin && tab === 'settings' && (
          <div className="adm-settings adm-settings--redesign">

            {/* GROUP: Appearance */}
            {showSection('appearance') && (
            <div className="sg">
              <div className="sg-body">
                <div className="sg-row">
                  <div className="sg-field">
                    <label className="sg-label">{L('Theme')}</label>
                    <div className="adm-set-options">
                      {['light', 'dark'].map(th => (
                        <button key={th} className={`adm-set-opt ${state.settings.theme === th ? 'adm-set-opt--active' : ''}`}
                          onClick={() => updateSettings({ theme: th })}>{th === 'light' ? L('Light') : L('Dark')}</button>
                      ))}
                    </div>
                  </div>
                  <div className="sg-field">
                    <label className="sg-label">{L('Interface Language')}</label>
                    <div className="adm-set-options">
                      {LANGUAGES.map(lang => (
                        <button key={lang.code} className={`adm-set-opt ${state.settings.uiLang === lang.code ? 'adm-set-opt--active' : ''}`}
                          onClick={() => updateSettings({ uiLang: lang.code })}>{lang.native}</button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="sg-field">
                  <label className="sg-label">{L('Accent Color')}</label>
                  <div className="adm-set-colors">
                    {['#4f8ff7', '#6366f1', '#8b5cf6', '#ec4899', '#ef4444', '#f97316', '#fbbf24', '#34d399', '#06b6d4', '#64748b'].map(c => (
                      <button key={c} className={`adm-set-color ${state.settings.accentColor === c ? 'adm-set-color--active' : ''}`}
                        style={{ background: c }} onClick={() => updateSettings({ accentColor: c })} />
                    ))}
                    <label className="adm-set-color-custom">
                      <input type="color" value={state.settings.accentColor || '#4f8ff7'}
                        onChange={e => updateSettings({ accentColor: e.target.value })} />
                      {L('Custom')}
                    </label>
                  </div>
                </div>
                <div className="sg-field">
                  <label className="sg-label">{L('Logo URL')}</label>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                                          <DraftField className="adm-input" type="url" aria-label={L('Logo URL')} placeholder="https://example.com/logo.png"
                        value={state.settings.logoUrl || ''} onSave={logoUrl => updateSettings({ logoUrl })} />
                    {state.settings.logoUrl && <img src={state.settings.logoUrl} style={{ height: 32, borderRadius: 6 }} alt="" />}
                  </div>
                </div>
                <div className="sg-field">
                  <label className="sg-label">{L('Background Animation')}</label>
                  <div className="adm-set-options">
                    {['none', 'particles', 'waves', 'gradient', 'aurora'].map(bg => (
                      <button key={bg} className={`adm-set-opt ${state.settings.backgroundTheme === bg ? 'adm-set-opt--active' : ''}`}
                        onClick={() => updateSettings({ backgroundTheme: bg })}>{L(bg)}</button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
            )}

            {/* GROUP: Sound & Voice */}
            {showSection('sound') && (
            <div className="sg">
              <div className="sg-body">
                <div className="sg-field">
                  <label className="sg-label">{L('Voice')}</label>
                  <div className="adm-set-options">
                    {[
                      { id: 'natural', name: 'Google natural voice' },
                      { id: 'basic', name: 'Basic voice' },
                    ].map(p => (
                      <button key={p.id} className={`adm-set-opt ${state.settings.voiceQuality === p.id ? 'adm-set-opt--active' : ''}`}
                        onClick={() => updateSettings({ voiceQuality: p.id })}>
                        {L(p.name)}
                      </button>
                    ))}
                  </div>
                  {!state.settings.hasNaturalVoice && (
                    <p className="sg-hint">{L('The natural voice needs GEMINI_API_KEY on the server. Until then the basic voice is used.')}</p>
                  )}
                </div>

                {state.settings.voiceQuality === 'natural' && state.settings.hasNaturalVoice && (
                  <div className="sg-field sg-field--full">
                    <label className="sg-label">{L('Speaker')} <span className="sg-label-hint">{L('(choose one, then press Test Voice)')}</span></label>
                    <div className="adm-voice-grid">
                      {VOICES.map(v => (
                        <button key={v.id} className={`adm-voice-card ${state.settings.voiceName === v.id ? 'adm-voice-card--active' : ''}`}
                          onClick={() => updateSettings({ voiceName: v.id })}>
                          <div className="adm-voice-name">{v.id}</div>
                          <div className="adm-voice-labels"><span className="adm-voice-tag">{L(v.gender)}</span></div>
                        </button>
                      ))}
                    </div>
                    {state.voiceUsage?.problem && (
                      <NowCard tone="warn" title={L('The natural voice is not working')}
                        text={`${L('The basic voice is being used instead.')} ${state.voiceUsage.problem.message} (${formatTime(state.voiceUsage.problem.at)})`} />
                    )}
                    {state.voiceUsage && (
                      <p className="sg-hint">{L('Recorded today: {used}. Every number and room is recorded once and reused, so calling again is free.', { used: state.voiceUsage.used })}</p>
                    )}
                  </div>
                )}

                <div className="sg-field sg-field--full">
                  <label className="sg-label">{L('Test Voice')}</label>
                  <div className="adm-tts-test">
                    {LANGUAGES.map(lang => (
                      <button key={lang.code} className="adm-tts-btn"
                        onClick={() => testSpeak(pieces({ action: 'next', lang: lang.code, ticketNumber: 1, counterName: state.counters[0]?.name, category: state.categories[0], voiceTexts: state.settings.voiceTexts }).map(p => p.text), lang.code, state.settings)}>
                        <span className="adm-tts-play">&#9654;</span>
                        <span>{lang.native}</span>
                      </button>
                    ))}
                  </div>
                  <div className="adm-tts-custom">
                    <input className="adm-input" type="text" placeholder={L('Type custom text to test…')} aria-label={L('Type custom text to test…')} id="tts-custom-input"
                      onKeyDown={e => { if (e.key === 'Enter' && e.target.value.trim()) testSpeak(e.target.value, state.settings.languages[0] || 'en', state.settings) }} />
                    <div className="adm-tts-custom-btns">
                      {LANGUAGES.filter(l => state.settings.languages.includes(l.code)).map(lang => (
                        <button key={lang.code} className="adm-tts-mini" onClick={() => { const v = document.getElementById('tts-custom-input')?.value; if (v?.trim()) testSpeak(v, lang.code, state.settings) }}>{lang.code.toUpperCase()}</button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="sg-row">
                  <div className="sg-field sg-field--full">
                    <label className="sg-label">{L('Sound Theme')} <span className="sg-label-hint">{L('(click to preview)')}</span></label>
                    <div className="adm-set-options">
                      {SOUND_THEMES.map(theme => (
                        <button key={theme} className={`adm-set-opt ${state.settings.soundTheme === theme ? 'adm-set-opt--active' : ''}`}
                          onClick={() => { updateSettings({ soundTheme: theme }); playChime(theme, state.settings.volume) }}>{theme}</button>
                      ))}
                    </div>
                  </div>
                  <div className="sg-field">
                    <label className="sg-label">{L('Volume')}</label>
                    <input type="range" aria-label={L('Volume')} min="0" max="1" step="0.1" className="adm-range"
                      value={state.settings.volume} onChange={e => updateSettings({ volume: parseFloat(e.target.value) })} />
                  </div>
                </div>
                <div className="sg-field">
                  <label className="sg-label">{L('Voice Languages')}</label>
                  <div className="adm-set-options">
                    {LANGUAGES.map(lang => (
                      <button key={lang.code} className={`adm-set-opt ${state.settings.languages.includes(lang.code) ? 'adm-set-opt--active' : ''}`}
                        onClick={() => {
                          const langs = state.settings.languages.includes(lang.code) ? state.settings.languages.filter(l => l !== lang.code) : [...state.settings.languages, lang.code]
                          if (langs.length > 0) updateSettings({ languages: langs })
                        }}>{lang.native}</button>
                    ))}
                  </div>
                </div>
                <div className="sg-field sg-field--full">
                  <label className="sg-label">{L('Announcement Text')}</label>
                  <p className="sg-hint">
                    {L('Customize what the voice says for "Call Next" and "Recall". Available placeholders:')} <code>{'{n}'}</code> {L('ticket number,')}
                    <code>{' {counter} '}</code> {L('counter name,')}
                    <code>{' {category} '}</code> {L('visit type. Leave blank to use the default.')}
                  </p>
                  {[
                    { action: 'next', label: 'Call Next' },
                    { action: 'recall', label: 'Recall' },
                  ].map(({ action, label }) => (
                    <div key={action} style={{ marginTop: 12 }}>
                      <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--gray-2)', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                        {L(label)}
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                        {['en', 'ar'].map(lang => (
                          <DraftField
                            multiline
                            maxLength={300}
                            aria-label={`${L(label)} (${lang})`}
                            key={lang}
                            className="adm-textarea"
                            rows={2}
                            placeholder={lang === 'ar'
                              ? (action === 'next'
                                ? '{category}، رقم {n}، تفضل إلى {counter}'
                                : 'تذكير، {category}، رقم {n}، تفضل إلى {counter}')
                              : (action === 'next'
                                ? 'Now serving {category} number {n} at {counter}'
                                : 'Recalling {category} number {n} at {counter}')}
                            value={state.settings.voiceTexts?.[action]?.[lang] || ''}
                            onSave={text => {
                              const cur = state.settings.voiceTexts || { next: { en: '', ar: '' }, recall: { en: '', ar: '' } }
                              updateSettings({
                                voiceTexts: {
                                  ...cur,
                                  [action]: { ...(cur[action] || {}), [lang]: text },
                                },
                              })
                            }}
                            style={{ direction: lang === 'ar' ? 'rtl' : 'ltr' }}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

              </div>
            </div>
            )}

            {/* GROUP: Display */}
            {showSection('display') && (
            <div className="sg">
              <div className="sg-body">
                <div className="sg-field sg-field--full">
                  <label className="sg-label">{L('Layout')}</label>
                  <div className="adm-layout-grid">
                    {DISPLAY_LAYOUTS.map(l => (
                      <button key={l.id} className={`adm-layout-opt ${state.settings.displayLayout === l.id ? 'adm-layout-opt--active' : ''}`}
                        onClick={() => updateSettings({ displayLayout: l.id })}>
                        <span className="adm-layout-name">{L(l.name)}</span>
                        <span className="adm-layout-desc">{L(l.desc)}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="sg-row">
                  <div className="sg-field">
                    <label className="sg-label">{L('Floor Map')}</label>
                    <p className="sg-hint">{L('A row of rooms along the bottom of the TV.')}</p>
                    <button className={`adm-set-toggle ${state.settings.floorMapEnabled ? 'adm-set-toggle--on' : ''}`}
                      onClick={() => updateSettings({ floorMapEnabled: !state.settings.floorMapEnabled })}>
                      {state.settings.floorMapEnabled ? L('Shown') : L('Hidden')}</button>
                  </div>
                  <div className="sg-field">
                    <label className="sg-label">{L('Smart Routing')}</label>
                    <p className="sg-hint">{L('New patients go straight to the first free room.')}</p>
                    <button className={`adm-set-toggle ${state.settings.smartRouting ? 'adm-set-toggle--on' : ''}`}
                      onClick={() => updateSettings({ smartRouting: !state.settings.smartRouting })}>
                      {state.settings.smartRouting ? L('Enabled') : L('Disabled')}</button>
                  </div>
                </div>
              </div>
            </div>
            )}

            {/* GROUP: Automation */}
            {showSection('automation') && (
            <div className="sg">
              <div className="sg-body">
                <div className="sg-row">
                  <div className="sg-field">
                    <label className="sg-label">{L('Idle Timeout')}</label>
                    <p className="sg-hint">{L('Auto-close counter after inactivity (0 = off)')}</p>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <DraftField className="adm-input" type="number" min="0" max="1440" style={{ width: 80 }} aria-label={L('Idle Timeout')}
                        value={state.settings.idleTimeout || 0}
                        onSave={v => updateSettings({ idleTimeout: parseInt(v) || 0 })} />
                      <span style={{ fontSize: 12, color: 'var(--gray-2)' }}>{L('min')}</span>
                    </div>
                  </div>
                </div>
                <p className="sg-hint">{L('What each room handles is set under Clinic Setup, Counters.')}</p>
              </div>
            </div>
            )}

            {/* GROUP: Media */}
            {showSection('signage') && (
            <div className="sg">
              <div className="sg-body">
                <div className="sg-field sg-field--full">
                  <label className="sg-label">{L('Slides')}</label>
                  <p className="sg-hint">{L('Add image/video URLs to rotate on display')}</p>
                  <div className="adm-announce-form">
                    <input className="adm-input" type="text" aria-label={L('Slides')} placeholder="https://example.com/slide.jpg"
                      value={slideUrl} onChange={e => setSlideUrl(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter' && slideUrl.trim()) { updateSettings({ mediaSlides: [...(state.settings.mediaSlides || []), slideUrl.trim()] }); setSlideUrl('') } }} />
                    <button className="adm-join-btn" onClick={() => { if (slideUrl.trim()) { updateSettings({ mediaSlides: [...(state.settings.mediaSlides || []), slideUrl.trim()] }); setSlideUrl('') } }}>{L('Add')}</button>
                  </div>
                  {(state.settings.mediaSlides || []).map((s, i) => (
                    <div key={i} className="adm-announce-item" style={{ marginTop: 4 }}>
                      <span style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>{s}</span>
                      <button className="adm-announce-rm" aria-label={L('Delete')} onClick={() => updateSettings({ mediaSlides: state.settings.mediaSlides.filter((_, j) => j !== i) })}>×</button>
                    </div>
                  ))}
                </div>
                {(state.settings.mediaSlides || []).length > 0 && (
                  <div className="sg-field">
                    <label className="sg-label">{L('Slide Interval')}</label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <DraftField className="adm-input" type="number" min="5" max="3600" style={{ width: 80 }} aria-label={L('Slide Interval')}
                        value={state.settings.signageInterval || 10}
                        onSave={v => updateSettings({ signageInterval: Math.max(5, parseInt(v) || 10) })} />
                      <span style={{ fontSize: 12, color: 'var(--gray-2)' }}>{L('seconds')}</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
            )}

            {/* GROUP: Advanced */}
            {showSection('advanced') && (
            <div className="sg">
              <div className="sg-body">
                <div className="sg-field sg-field--full">
                  <label className="sg-label">{L('Custom CSS')}</label>
                  <p className="sg-hint">{L('Inject custom styles across all pages')}</p>
                                    <DraftField multiline className="adm-textarea" rows={6} placeholder="/* .dsp-counter { border-radius: 0; } */"
                    aria-label={L('Custom CSS')} spellCheck={false} value={state.settings.customCSS || ''}
                    onSave={customCSS => updateSettings({ customCSS })} />
                </div>
                <div className="sg-field">
                  <label className="sg-label">{L('Reset Queue')}</label>
                  <p className="sg-hint">{L('Clears all tickets and starts numbering from 1. Daily totals are kept.')}</p>
                  <button className="adm-modal-btn adm-modal-btn--danger" style={{ flex: 'none' }} onClick={() => setAsk({
                    title: L('Reset the queue?'),
                    body: L('All {n} tickets will be cleared, including patients still waiting. This cannot be undone.', { n: state.tickets.length }),
                    confirm: L('Reset'),
                    run: () => act('admin:reset', {}, L('Queue cleared. Numbers start again from 1.')),
                  })}>{L('Reset Queue')}</button>
                </div>
              </div>
            </div>
            )}

          </div>
        )}
      </div>
      </div>

      {/* Modals */}
      <AnimatePresence>
        {callConfirm && (() => {
          const t = callConfirm.ticket
          const cat = t ? state.categories.find(c => c.id === t.categoryId) : null
          const stage = cat?.stages?.[t?.currentStage || 0]
          // The current patient (if any) gets auto-advanced or auto-completed by the
          // server when Call Next fires; show what's about to happen to them too.
          const curCat = currentTicket ? state.categories.find(c => c.id === currentTicket.categoryId) : null
          const curStages = curCat?.stages || []
          const curStageIdx = currentTicket?.currentStage || 0
          const curStage = curStages[curStageIdx]
          const curHandled = !counter?.stageIds?.length || (curStage && counter.stageIds.includes(curStage.id))
          const curWillAdvance = currentTicket && curHandled && curStageIdx + 1 < curStages.length
          const curNextStage = curWillAdvance ? curStages[curStageIdx + 1] : null
          // Show modal as a meaningful action whenever there's *something* to do.
          const nothingToDo = !t && !currentTicket
          return (
            <motion.div className="adm-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setCallConfirm(null)}>
              <motion.div className="adm-modal" role="dialog" aria-modal="true" initial={{ scale: 0.95 }} animate={{ scale: 1 }} exit={{ scale: 0.95 }}
                onClick={e => e.stopPropagation()}>
                {nothingToDo ? (
                  <>
                    <h3>{L('Nothing to do')}</h3>
                    <p style={{ fontSize: 13, color: 'var(--gray-2)', padding: '12px 0' }}>
                      {L("No waiting patient matches this counter's stages, and no patient is being served. Click a patient in the Waiting list to call them directly.")}
                    </p>
                    <div className="adm-modal-btns">
                      <button className="adm-modal-btn adm-modal-btn--primary" onClick={() => setCallConfirm(null)} autoFocus>{L('OK')}</button>
                    </div>
                  </>
                ) : (
                  <>
                    <h3>{t
                      ? (callConfirm.specific ? L('Call this patient?') : L('Call next patient?'))
                      : (curWillAdvance ? L('Send to {name}?', { name: roomLabel(curNextStage.name, lang) }) : L('Finish with this patient?'))
                    }</h3>
                    {t && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '12px 0' }}>
                        <div style={{ fontFamily: 'var(--font-mono)', fontSize: 32, fontWeight: 800, color: 'var(--white)' }}>
                          {t.displayNumber || padNumber(t.number)}
                        </div>
                        {cat && <div style={{ fontSize: 13, color: ink(cat.color), fontWeight: 600 }}>{categoryLabel(cat, lang)}</div>}
                        {stage && (
                          <div style={{ fontSize: 11, color: 'var(--gray-2)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                            {L('Stage: {name}', { name: roomLabel(stage.name, lang) })}
                          </div>
                        )}
                        {t.notes && <div style={{ fontSize: 12, color: 'var(--gray-1)', marginTop: 4 }}>{L('Patient: {name}', { name: t.notes })}</div>}
                      </div>
                    )}
                    {currentTicket && (
                      <p style={{ fontSize: 12, color: 'var(--gray-2)', padding: '8px 0', borderTop: t ? '1px solid var(--border)' : 'none', marginTop: t ? 8 : 0 }}>
                        {curWillAdvance
                          ? L('Current patient {n} → {stage}', { n: currentTicket.displayNumber || padNumber(currentTicket.number), stage: roomLabel(curNextStage.name, lang) })
                          : L('Current patient {n} will be marked done', { n: currentTicket.displayNumber || padNumber(currentTicket.number) })}
                      </p>
                    )}
                    <div className="adm-modal-btns">
                      <button className="adm-modal-btn" onClick={() => setCallConfirm(null)}>{L('Cancel')}</button>
                      <button className="adm-modal-btn adm-modal-btn--primary" onClick={confirmCall} autoFocus>
                        {t ? L('Call') : (curWillAdvance ? L('Send to {name}', { name: roomLabel(curNextStage.name, lang) }) : L('Finish'))}
                      </button>
                    </div>
                  </>
                )}
              </motion.div>
            </motion.div>
          )
        })()}

        {ask && (
          <motion.div className="adm-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={() => setAsk(null)} onKeyDown={e => { if (e.key === 'Escape') setAsk(null) }}>
            <motion.div className="adm-modal" role="alertdialog" aria-modal="true" aria-label={ask.title}
              initial={{ scale: 0.95 }} animate={{ scale: 1 }} exit={{ scale: 0.95 }} onClick={e => e.stopPropagation()}>
              <h3>{ask.title}</h3>
              <p>{ask.body}</p>
              <div className="adm-modal-btns">
                <button className="adm-modal-btn" onClick={() => setAsk(null)} autoFocus>{L('Cancel')}</button>
                <button className="adm-modal-btn adm-modal-btn--danger" onClick={() => { ask.run(); setAsk(null) }}>{ask.confirm}</button>
              </div>
            </motion.div>
          </motion.div>
        )}

        {transferModal && (
          <motion.div className="adm-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <motion.div className="adm-modal adm-modal--wide" role="dialog" aria-modal="true" initial={{ scale: 0.95 }} animate={{ scale: 1 }} exit={{ scale: 0.95 }}>
              <h3>{L('Transfer {n}', { n: transferModal.displayNumber || padNumber(transferModal.number) })}</h3>

              <div className="adm-transfer-section">
                <p className="adm-transfer-label">{L('Send to another room (emergency, switch operator):')}</p>
                <div className="adm-transfer-rooms">
                  {state.counters.filter(c => c.id !== counterId && c.status === 'open').map(c => {
                    // Resolve all stage names this counter handles, joined with ·
                    const stageNames = (c.stageIds || []).map(sid => {
                      for (const cat of state.categories) {
                        const s = cat.stages?.find(st => st.id === sid)
                        if (s) return s.name
                      }
                      return null
                    }).filter(Boolean).join(' · ')
                    return (
                      <button key={c.id} className="adm-transfer-room"
                        onClick={() => handleTransferToRoom(c.id)}>
                        <span className="adm-transfer-room-name">{roomLabel(c.name, lang)}</span>
                        {c.operatorName && <span className="adm-transfer-room-op">{c.operatorName}</span>}
                        {stageNames && <span className="adm-transfer-room-stage">{stageNames}</span>}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="adm-transfer-divider" />

              <div className="adm-transfer-section">
                <p className="adm-transfer-label">{L('Or change visit type (different workflow):')}</p>
                <div className="adm-transfer-cats">
                  {state.categories.filter(c => c.id !== transferModal.categoryId).map(cat => (
                    <button key={cat.id} className="adm-transfer-cat" style={{ borderColor: cat.color }}
                      onClick={() => handleTransfer(cat.id)}>
                      {cat.name}
                    </button>
                  ))}
                </div>
              </div>

              <button className="adm-modal-btn" onClick={() => setTransferModal(null)} style={{ marginTop: 12, width: '100%' }}>{L('Cancel')}</button>
            </motion.div>
          </motion.div>
        )}

        {noteModal && (
          <motion.div className="adm-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <motion.div className="adm-modal" role="dialog" aria-modal="true" initial={{ scale: 0.95 }} animate={{ scale: 1 }} exit={{ scale: 0.95 }}>
              <h3>{L('Note for {n}', { n: noteModal.displayNumber || padNumber(noteModal.number) })}</h3>
              <textarea
                className="adm-textarea"
                value={noteText}
                onChange={e => setNoteText(e.target.value)}
                placeholder={L('e.g. Customer stepped out…')}
                autoFocus
              />
              <div className="adm-modal-btns">
                <button className="adm-modal-btn" onClick={() => setNoteModal(null)}>{L('Cancel')}</button>
                <button className="adm-modal-btn adm-modal-btn--primary" onClick={handleSaveNote}>{L('Save')}</button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {help.open && <HelpPanel onClose={help.hide} />}
    </div>
  )
}
