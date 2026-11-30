import { useState } from 'react'
import { Link, NavLink } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { useSocket } from '../../context/SocketContext'
import { padNumber } from '../../utils/formatters'
import { categoryLabel, roomLabel } from '../../utils/i18n'
import { ink } from '../../utils/color'
import { L } from '../../utils/staffText'
import { SetupList } from '../../components/Guide'
import './Landing.css'

const PUBLIC_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/></svg> },
  { to: '/display', label: 'Live Display', icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="2" y="3" width="12" height="9" rx="1"/><path d="M5 14h6M8 12v2"/></svg> },
  { to: '/kiosk', label: 'Customer Kiosk', icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="3" y="2" width="10" height="12" rx="1"/><path d="M6 6h4M6 9h4M6 12h2"/></svg> },
  { to: '/track', label: 'Track Position', icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="8" cy="8" r="6"/><path d="M8 5v3l2 2"/></svg> },
]

const ADMIN_GROUPS = [
  {
    title: 'Operations',
    items: [
      { to: '/admin', label: 'Operate Counter', icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M2 4h12M2 8h12M2 12h8"/></svg> },
      { to: '/admin?tab=analytics', label: 'Analytics', icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M2 13V3M2 13h12M5 10V7M8 10V5M11 10V8"/></svg> },
      { to: '/admin?tab=announce', label: 'Announcements', icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M3 6v4l8 3V3l-8 3zM3 6H2v4h1"/></svg> },
    ],
  },
  {
    title: 'Configuration',
    items: [
      { to: '/admin?tab=categories&section=services', label: 'Visit types', icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/></svg> },
      { to: '/admin?tab=categories&section=counters', label: 'Counters', icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M2 4h12M2 8h12M2 12h12"/></svg> },
      { to: '/admin?tab=categories&section=branches', label: 'Branches', icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M3 14V6l5-4 5 4v8M6 10h4M6 14v-3h4v3"/></svg> },
      { to: '/admin?tab=categories&section=webhooks', label: 'Connections', icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="4" cy="12" r="2"/><circle cx="12" cy="4" r="2"/><path d="M5.5 11L11 5.5"/></svg> },
    ],
  },
  {
    title: 'System',
    items: [
      { to: '/admin?tab=audit&section=log', label: 'Activity', icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="3" y="2" width="10" height="12" rx="1"/><path d="M6 6h4M6 9h4M6 12h2"/></svg> },
      { to: '/admin?tab=audit&section=shifts', label: 'Shifts', icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="8" cy="8" r="6"/><path d="M8 5v3l2 2"/></svg> },
      { to: '/admin?tab=audit&section=access', label: 'Passwords', icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="3" y="7" width="10" height="7" rx="1"/><path d="M5 7V4a3 3 0 016 0v3"/></svg> },
    ],
  },
  {
    title: 'Settings',
    items: [
      { to: '/admin?tab=settings&section=appearance', label: 'Appearance', icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="8" cy="8" r="6"/><path d="M8 2a6 6 0 000 12"/></svg> },
      { to: '/admin?tab=settings&section=sound', label: 'Sound & Voice', icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M3 6v4h2l3 3V3L5 6H3z"/><path d="M11 5.5a3 3 0 010 5"/></svg> },
      { to: '/admin?tab=settings&section=display', label: 'Display', icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="1" y="2" width="14" height="9" rx="1"/><path d="M5 14h6M8 11v3"/></svg> },
      { to: '/admin?tab=settings&section=automation', label: 'Automation', icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><circle cx="8" cy="8" r="2"/><path d="M8 1v2M8 13v2M1 8h2M13 8h2"/></svg> },
      { to: '/admin?tab=settings&section=signage', label: 'Digital Signage', icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="2" y="3" width="12" height="10" rx="1"/><path d="M6 6l4 2.5L6 11V6z"/></svg> },
      { to: '/admin?tab=settings&section=advanced', label: 'Advanced', icon: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M11 2H5l-3 6 3 6h6l3-6-3-6z"/></svg> },
    ],
  },
]

export default function Landing() {
  const { state, login, logout } = useSocket()
  const { waiting, served } = state.counts
  const activeCounters = state.counters.filter(c => c.status === 'open').length

  const isAdmin = state.role === 'admin'
  const [pwModal, setPwModal] = useState(false)
  const [pwInput, setPwInput] = useState('')
  const [pwError, setPwError] = useState('')

  const handleUnlock = async () => {
    if (!pwInput) return
    const res = await login(pwInput)
    setPwInput('')
    if (res.error) { setPwError(res.error); return }
    setPwModal(false)
    setPwError('')
  }

  return (
    <div className="land">
      {/* Sidebar */}
      <aside className="land-sidenav">
        <div className="land-sidenav-head">
          <div className="land-mark">Q</div>
          <div>
            <div className="land-sidenav-title">{L('Queue System')}</div>
            <div className="land-sidenav-sub">v1.0</div>
          </div>
        </div>

        <div className="land-sidenav-list">
          {/* Always visible — Operate Counter only */}
          <div className="land-sidenav-section">{L('Operations')}</div>
          <Link to="/admin" className="land-sidenav-item">
            <span className="land-sidenav-icon"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M2 4h12M2 8h12M2 12h8"/></svg></span>
            <span>{L('Operate Counter')}</span>
          </Link>

          {/* Admin-locked items */}
          {isAdmin && (
            <>
              <div className="land-sidenav-section">{L('Pages')}</div>
              {PUBLIC_ITEMS.map(item => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end
                  className={({ isActive }) => `land-sidenav-item ${isActive ? 'land-sidenav-item--active' : ''}`}
                >
                  <span className="land-sidenav-icon">{item.icon}</span>
                  <span>{L(item.label)}</span>
                </NavLink>
              ))}

              {ADMIN_GROUPS.map(group => (
                <div key={group.title}>
                  <div className="land-sidenav-section">{L(group.title)}</div>
                  {group.items.filter(i => i.to !== '/admin').map(item => (
                    <Link key={item.to} to={item.to} className="land-sidenav-item">
                      <span className="land-sidenav-icon">{item.icon}</span>
                      <span>{L(item.label)}</span>
                    </Link>
                  ))}
                </div>
              ))}
            </>
          )}
        </div>

        <div className="land-sidenav-foot">
          {isAdmin ? (
            <button className="land-sidenav-lock land-sidenav-lock--unlocked" onClick={logout}>
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="3" y="7" width="10" height="7" rx="1"/><path d="M5 7V4a3 3 0 016 0"/></svg>
              {L('Sign Out')}
            </button>
          ) : (
            <button className="land-sidenav-lock" onClick={() => setPwModal(true)}>
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="3" y="7" width="10" height="7" rx="1"/><path d="M5 7V4a3 3 0 016 0v3"/></svg>
              {L('Sign In')}
            </button>
          )}
          {!isAdmin && state.role !== 'public' && (
            <button className="land-sidenav-lock" onClick={logout}>{L('Sign Out')} ({L(state.role)})</button>
          )}
          <div className="land-sidenav-foot-stat">
            <span className="land-sidenav-foot-val">{activeCounters}</span>
            <span className="land-sidenav-foot-label">{L('counters open')}</span>
          </div>
        </div>
      </aside>

      {/* Main content */}
      <div className="land-main">
        <div className="land-bg">
          <div className="land-orb land-orb--1" />
          <div className="land-orb land-orb--2" />
          <div className="land-orb land-orb--3" />
        </div>

        <div className="land-scroll">
          <div className="land-inner">
            <motion.div
              className="land-hero"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6 }}
            >
              <h1 className="land-title">{L('Queue System')}</h1>
              {state.settings.uiLang !== 'ar' && <p className="land-subtitle ar">نظام إدارة الطوابير</p>}
            </motion.div>

            <motion.div
              className="land-stats"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15, duration: 0.5 }}
            >
              <div className="land-stat">
                <span className="land-stat-val">{waiting}</span>
                <span className="land-stat-label">{L('Waiting')}</span>
              </div>
              <div className="land-stat-sep" />
              <div className="land-stat">
                <span className="land-stat-val">{served}</span>
                <span className="land-stat-label">{L('Served')}</span>
              </div>
              <div className="land-stat-sep" />
              <div className="land-stat">
                <span className="land-stat-val">{activeCounters}</span>
                <span className="land-stat-label">{L('Counters')}</span>
              </div>
            </motion.div>

            {isAdmin && <SetupList state={state} />}

            <nav className="land-go">
              <Link to="/admin" className="land-go-card land-go-card--main">
                <strong>{L('Operate Counter')}</strong>
                <span>{L('I work here. Call patients to my room.')}</span>
              </Link>
              <Link to="/dashboard" className="land-go-card">
                <strong>{L('Dashboard')}</strong>
                <span>{L('See every room at once.')}</span>
              </Link>
              <Link to="/kiosk" className="land-go-card">
                <strong>{L('Kiosk')}</strong>
                <span>{L('Patients take a ticket here.')}</span>
              </Link>
              <Link to="/display" className="land-go-card">
                <strong>{L('TV screen')}</strong>
                <span>{L('Shows and speaks the numbers.')}</span>
              </Link>
              <Link to="/track" className="land-go-card">
                <strong>{L('Track a ticket')}</strong>
                <span>{L('Find your place in the queue.')}</span>
              </Link>
            </nav>

            {/* Currently serving preview */}
            {state.counters.some(c => c.currentTicket) && (
              <motion.div
                className="land-serving"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ delay: 0.5 }}
              >
                <span className="land-serving-label">{L('Now Serving')}</span>
                <div className="land-serving-nums">
                  {state.counters.filter(c => c.currentTicket).map(c => {
                    const t = state.tickets.find(tk => tk.number === c.currentTicket)
                    if (!t) return null
                    const cat = state.categories.find(ct => ct.id === t.categoryId)
                    return (
                      <div key={c.id} className="land-serving-item">
                        <span className="land-serving-counter">{roomLabel(c.name, state.settings.uiLang)}</span>
                        <span className="land-serving-num">{t.displayNumber || padNumber(t.number)}</span>
                        {cat && <span className="land-serving-cat" style={{ color: ink(cat.color) }}>{categoryLabel(cat, state.settings.uiLang)}</span>}
                      </div>
                    )
                  })}
                </div>
              </motion.div>
            )}
          </div>
        </div>
      </div>

      {/* Admin password modal */}
      <AnimatePresence>
        {pwModal && (
          <motion.div className="land-pw-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <motion.div className="land-pw-card"
              initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}>
              <svg width="28" height="28" viewBox="0 0 28 28" fill="none" stroke="var(--blue)" strokeWidth="1.5" style={{ marginBottom: 12 }}>
                <rect x="5" y="13" width="18" height="12" rx="2"/>
                <path d="M9 13V8a5 5 0 0110 0v5"/>
              </svg>
              <h2>{L('Sign In')}</h2>
              <p>{L('Enter your password.')}</p>
              <input
                className="land-pw-input"
                type="password"
                placeholder={L('Password')}
                aria-label={L('Password')}
                autoComplete="current-password"
                value={pwInput}
                onChange={e => { setPwInput(e.target.value); setPwError('') }}
                onKeyDown={e => e.key === 'Enter' && handleUnlock()}
                autoFocus
              />
              {pwError && <div className="land-pw-error" role="alert">{pwError}</div>}
              <div className="land-pw-btns">
                <button className="land-pw-btn land-pw-btn--cancel" onClick={() => { setPwModal(false); setPwInput(''); setPwError('') }}>{L('Cancel')}</button>
                <button className="land-pw-btn land-pw-btn--ok" onClick={handleUnlock}>{L('Sign In')}</button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
