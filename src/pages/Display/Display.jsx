import { useEffect, useState, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useSocket } from '../../context/SocketContext'
import NumberDisplay from '../../components/NumberDisplay'
import VoiceAnnouncer from '../../components/VoiceAnnouncer'
import { padNumber, locale } from '../../utils/formatters'
import { t, categoryLabel, roomLabel } from '../../utils/i18n'
import { ink } from '../../utils/color'
import { DISPLAY_LAYOUTS } from '../../utils/layouts'
import { L } from '../../utils/staffText'
import { primeAudio } from '../../utils/sounds'
import { unlockVoice } from '../../hooks/useVoice'
import './Display.css'

const WMO_ICONS = {
  0: '☀️', 1: '🌤', 2: '⛅', 3: '☁️',
  45: '🌫', 48: '🌫',
  51: '🌦', 53: '🌦', 55: '🌧',
  61: '🌧', 63: '🌧', 65: '🌧',
  71: '🌨', 73: '🌨', 75: '❄️',
  80: '🌦', 81: '🌧', 82: '⛈',
  95: '⛈', 96: '⛈', 99: '⛈',
}

function useWeather() {
  const [weather, setWeather] = useState(null)

  useEffect(() => {
    let cancelled = false

    async function fetchWeather(lat, lon) {
      try {
        const res = await fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code&timezone=auto`
        )
        const data = await res.json()
        if (!cancelled && data.current) {
          setWeather({
            temp: Math.round(data.current.temperature_2m),
            unit: data.current_units?.temperature_2m || '°C',
            code: data.current.weather_code,
            icon: WMO_ICONS[data.current.weather_code] || '🌡',
          })
        }
      } catch {}
    }

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => fetchWeather(pos.coords.latitude, pos.coords.longitude),
        () => {} // silently fail if denied
      )
    }

    // Refresh every 10 minutes
    const interval = setInterval(() => {
      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (pos) => fetchWeather(pos.coords.latitude, pos.coords.longitude),
          () => {}
        )
      }
    }, 600000)

    return () => { cancelled = true; clearInterval(interval) }
  }, [])

  return weather
}

// The patient being called right now, for a few seconds.
function useCalled() {
  const { announced } = useSocket()
  const [called, setCalled] = useState(null)
  const first = useRef(announced) // ignore a call made before this screen opened
  useEffect(() => {
    if (!announced || announced === first.current) return
    setCalled(announced)
    const timer = setTimeout(() => setCalled(null), 10000)
    return () => clearTimeout(timer)
  }, [announced])
  return called
}

export default function Display() {
  const { state } = useSocket()
  const called = useCalled()
  const [clock, setClock] = useState(new Date())
  const [isFs, setIsFs] = useState(false)
  const [signageMode, setSignageMode] = useState(false)
  const [slideIdx, setSlideIdx] = useState(0)
  const [audioLocked, setAudioLocked] = useState(false)
  const weather = useWeather()
  const lang = state.settings.uiLang || 'en'
  const slides = state.settings.mediaSlides || []
  const layout = DISPLAY_LAYOUTS.some(l => l.id === state.settings.displayLayout) ? state.settings.displayLayout : 'classic'

  useEffect(() => {
    const i = setInterval(() => setClock(new Date()), 1000)
    return () => clearInterval(i)
  }, [])

  // Browsers block audio until the user has interacted with the tab. Show a
  // one-shot "click to enable sound" banner so the operator knows why the
  // first call was silent — clicking primes the audio pipeline so subsequent
  // ticket announcements actually play.
  useEffect(() => {
    primeAudio(unlockVoice)
    try {
      const probe = new (window.AudioContext || window.webkitAudioContext)()
      if (probe.state === 'suspended') setAudioLocked(true)
      probe.close().catch(() => {})
    } catch {}
    const unlock = () => { unlockVoice(); setAudioLocked(false) }
    const blocked = () => setAudioLocked(true)
    window.addEventListener('voice-blocked', blocked)
    window.addEventListener('click', unlock)
    window.addEventListener('keydown', unlock)
    window.addEventListener('touchstart', unlock)
    return () => {
      window.removeEventListener('voice-blocked', blocked)
      window.removeEventListener('click', unlock)
      window.removeEventListener('keydown', unlock)
      window.removeEventListener('touchstart', unlock)
    }
  }, [])

  // Signage rotation: alternate between queue and slides
  useEffect(() => {
    if (slides.length === 0) { setSignageMode(false); return }
    const interval = (state.settings.signageInterval || 10) * 1000
    const timer = setInterval(() => {
      setSignageMode(prev => {
        if (prev) {
          setSlideIdx(i => (i + 1) % slides.length)
          return false // switch back to queue
        }
        return true // switch to signage
      })
    }, interval)
    return () => clearInterval(timer)
  }, [slides.length, state.settings.signageInterval])

  const toggleFs = async () => {
    const el = document.documentElement
    try {
      if (!document.fullscreenElement) {
        if (el.requestFullscreen) await el.requestFullscreen()
        else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen()
        else if (el.msRequestFullscreen) await el.msRequestFullscreen()
        if ('wakeLock' in navigator) { try { await navigator.wakeLock.request('screen') } catch {} }
      } else {
        if (document.exitFullscreen) await document.exitFullscreen()
        else if (document.webkitExitFullscreen) await document.webkitExitFullscreen()
      }
    } catch {}
  }

  useEffect(() => {
    const h = () => setIsFs(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', h)
    document.addEventListener('webkitfullscreenchange', h)
    return () => { document.removeEventListener('fullscreenchange', h); document.removeEventListener('webkitfullscreenchange', h) }
  }, [])

  // Sanitize counter.currentTicket: it must point to a ticket that's actually
  // serving at this counter, otherwise the layouts would render the same ticket
  // both as "now serving" and as "waiting" when state desyncs (e.g. after a
  // transfer that didn't fully clear the source counter).
  const activeCounters = state.counters
    .filter(c => c.status === 'open')
    .map(c => {
      if (!c.currentTicket) return c
      const t = state.tickets.find(t => t.number === c.currentTicket)
      if (!t || t.status !== 'serving' || t.counterId !== c.id) {
        return { ...c, currentTicket: null }
      }
      return c
    })
  const allClosed = activeCounters.length === 0
  const waitingTickets = state.tickets.filter(t => t.status === 'waiting').sort((a, b) => a.number - b.number)
  const servedTickets = state.tickets.filter(t => t.status === 'served').sort((a, b) => b.completedAt - a.completedAt)
  const totalWaiting = waitingTickets.length

  const clockStr = clock.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hour12: true })
  const dateStr = clock.toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric' })

  return (
    <div className="dsp">
      <VoiceAnnouncer />
      <div className="dsp-bg" />

      {audioLocked && (
        <button
          type="button"
          onClick={() => setAudioLocked(false)}
          style={{
            position: 'fixed', inset: 0, zIndex: 9999,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            background: 'rgba(0,0,0,0.55)', cursor: 'pointer',
          }}
        >
          <div style={{
            background: 'var(--bg-raised)', padding: '32px 40px', borderRadius: 16,
            border: '1px solid var(--border)', textAlign: 'center', maxWidth: 380,
          }}>
            <div style={{ fontSize: 36, marginBottom: 12 }}>🔊</div>
            <h2 style={{ fontSize: 18, fontWeight: 700, color: 'var(--white)', marginBottom: 8 }}>
              {L('Click to enable sound')}
            </h2>
            <p style={{ fontSize: 13, color: 'var(--gray-2)', lineHeight: 1.5 }}>
              {L('Browsers block audio until you interact with the page. Click anywhere to start hearing chime and voice announcements.')}
            </p>
          </div>
        </button>
      )}

      <AnimatePresence>
        {called && (() => {
          const tk = state.tickets.find(x => x.number === called.ticketNumber)
          return (
            <motion.div key={called.at} className="dsp-called" role="status"
              initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ duration: 0.35 }}>
              <bdi className="dsp-called-num">{tk?.displayNumber || padNumber(called.ticketNumber)}</bdi>
              <span className="dsp-called-text">
                <span className="dsp-called-go">{L('Please go to')}</span>
                <span className="dsp-called-room">{roomLabel(called.counterName, lang)}</span>
              </span>
            </motion.div>
          )
        })()}
      </AnimatePresence>

      {/* Logo */}
      {state.settings.logoUrl && (
        <img src={state.settings.logoUrl} className="dsp-logo" alt="" />
      )}

      {/* Announcement banner — scrolls right-off-screen → left-off-screen.
          Previously the JSX duplicated each item to fake a seamless loop, but
          for a short single announcement that looked like double text with
          two bullets. CSS now scrolls a single pass spanning the full screen. */}
      {state.announcements.length > 0 && (
        <div className="dsp-banner">
          <div className="dsp-banner-track">
            {state.announcements.map((a, i) => (
              <span key={i} className="dsp-banner-item">{a}</span>
            ))}
          </div>
        </div>
      )}


      {/* Digital signage overlay */}
      <AnimatePresence>
        {signageMode && slides.length > 0 && (
          <motion.div
            className="dsp-signage"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.8 }}
          >
            {slides[slideIdx]?.match(/\.(mp4|webm|ogg)(\?|$)/i) ? (
              <video src={slides[slideIdx]} className="dsp-signage-media" autoPlay muted loop />
            ) : (
              <img src={slides[slideIdx]} className="dsp-signage-media" alt="" />
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {allClosed ? (
        <div className="dsp-closed-wrap">
          <div className="dsp-closed-line" />
          <h1 className="dsp-closed-en">{t('serviceClosed', lang)}</h1>
          {lang !== 'ar' && <p className="dsp-closed-ar ar">{t('serviceClosed', 'ar')}</p>}
          <div className="dsp-closed-line" />
        </div>
      ) : (
        <div className="dsp-content">
          {/* Layout: Classic */}
          {layout === 'classic' && (
            <div className={`dsp-grid dsp-grid--${activeCounters.length > 12 ? 'many' : activeCounters.length}`}>
              {activeCounters.map(counter => {
                const ticket = counter.currentTicket ? state.tickets.find(t => t.number === counter.currentTicket) : null
                const cat = ticket ? state.categories.find(c => c.id === ticket.categoryId) : null
                return (
                  <motion.div key={counter.id} className={`dsp-counter ${called?.counterId === counter.id ? 'dsp-counter--called' : ''}`} layout>
                    <div className="dsp-counter-head">
                      <span className="dsp-counter-name">{roomLabel(counter.name, lang)}</span>
                      {counter.operatorName && <span className="dsp-counter-op">{counter.operatorName}</span>}
                    </div>
                    <div className="dsp-counter-num">
                      <AnimatePresence mode="wait">
                        {ticket ? (
                          <motion.div key={ticket.number} className="dsp-num-animate"
                            initial={{ scale: 0.3, opacity: 0, rotateX: -60 }}
                            animate={{ scale: 1, opacity: 1, rotateX: 0 }}
                            exit={{ scale: 1.3, opacity: 0, rotateX: 30, filter: 'blur(8px)' }}
                            transition={{ type: 'spring', stiffness: 150, damping: 18, duration: 0.6 }}>
                            <NumberDisplay number={ticket.number} label={ticket.displayNumber} size={activeCounters.length === 1 ? 'hero' : 'lg'} />
                          </motion.div>
                        ) : (
                          <motion.span key="idle" className="dsp-counter-idle" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>—</motion.span>
                        )}
                      </AnimatePresence>
                    </div>
                    {cat && <div className="dsp-counter-cat" style={{ color: ink(cat.color) }}>{categoryLabel(cat, lang)}</div>}
                  </motion.div>
                )
              })}
            </div>
          )}

          {/* Layout: Minimal — single focused number */}
          {layout === 'minimal' && (() => {
            const serving = activeCounters.filter(c => c.currentTicket)
            const latest = serving.length > 0 ? serving[serving.length - 1] : null
            const ticket = latest ? state.tickets.find(t => t.number === latest.currentTicket) : null
            return (
              <div className="dsp-minimal">
                <div className="dsp-minimal-label">{t('nowServing', lang)}</div>
                <AnimatePresence mode="wait">
                  <motion.div key={ticket?.number || 0}
                    initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 1.5, opacity: 0 }}
                    transition={{ type: 'spring', stiffness: 120, damping: 16 }}>
                    <NumberDisplay number={ticket?.number || 0} label={ticket?.displayNumber} size="hero" />
                  </motion.div>
                </AnimatePresence>
                {latest && <div className="dsp-minimal-counter">{roomLabel(latest.name, lang)}</div>}
              </div>
            )
          })()}

          {/* Layout: List — full queue list */}
          {layout === 'list' && (
            <div className="dsp-list-layout">
              <div className="dsp-list-serving">
                <div className="dsp-list-heading">{t('nowServing', lang)}</div>
                {activeCounters.filter(c => c.currentTicket).map(counter => {
                  const ticket = state.tickets.find(t => t.number === counter.currentTicket)
                  const cat = ticket ? state.categories.find(c => c.id === ticket.categoryId) : null
                  return (
                    <div key={counter.id} className="dsp-list-row dsp-list-row--serving">
                      <span className="dsp-list-num">{(ticket.displayNumber || padNumber(ticket.number))}</span>
                      <span className="dsp-list-counter">{roomLabel(counter.name, lang)}</span>
                      {cat && <span className="dsp-list-cat" style={{ color: ink(cat.color) }}>{categoryLabel(cat, lang)}</span>}
                    </div>
                  )
                })}
              </div>
              <div className="dsp-list-waiting">
                <div className="dsp-list-heading">{t('upcoming', lang)} ({waitingTickets.length})</div>
                <div className="dsp-list-scroll">
                  {waitingTickets.map(tk => {
                    const cat = state.categories.find(c => c.id === tk.categoryId)
                    return (
                      <div key={tk.number} className="dsp-list-row">
                        <span className="dsp-list-num">{(tk.displayNumber || padNumber(tk.number))}</span>
                        {cat && <span className="dsp-list-cat" style={{ color: ink(cat.color) }}>{categoryLabel(cat, lang)}</span>}
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Layout: Spotlight — large hero + sidebar queue */}
          {layout === 'spotlight' && (() => {
            const serving = activeCounters.filter(c => c.currentTicket)
            const main = serving.length > 0 ? serving[serving.length - 1] : null
            const mainTicket = main ? state.tickets.find(t => t.number === main.currentTicket) : null
            const mainCat = mainTicket ? state.categories.find(c => c.id === mainTicket.categoryId) : null
            return (
              <div className="dsp-spot">
                <div className="dsp-spot-main">
                  <div className="dsp-spot-label">{t('nowServing', lang)}</div>
                  <AnimatePresence mode="wait">
                    <motion.div key={mainTicket?.number || 0}
                      initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -60, opacity: 0 }}
                      transition={{ type: 'spring', stiffness: 120, damping: 18 }}>
                      <NumberDisplay number={mainTicket?.number || 0} label={mainTicket?.displayNumber} size="hero" />
                    </motion.div>
                  </AnimatePresence>
                  <div className="dsp-spot-info">
                    {main && <span className="dsp-spot-counter">{roomLabel(main.name, lang)}</span>}
                    {mainCat && <span className="dsp-spot-cat" style={{ color: ink(mainCat.color) }}>{categoryLabel(mainCat, lang)}</span>}
                  </div>
                </div>
                <div className="dsp-spot-side">
                  {serving.length > 1 && (
                    <div className="dsp-spot-others">
                      <div className="dsp-spot-side-label">{L('Also Serving')}</div>
                      {serving.slice(0, -1).map(c => {
                        const tk = state.tickets.find(t => t.number === c.currentTicket)
                        return tk && (
                          <div key={c.id} className="dsp-spot-other">
                            <span className="dsp-spot-other-num">{(tk.displayNumber || padNumber(tk.number))}</span>
                            <span className="dsp-spot-other-name">{roomLabel(c.name, lang)}</span>
                          </div>
                        )
                      })}
                    </div>
                  )}
                  <div className="dsp-spot-queue">
                    <div className="dsp-spot-side-label">{t('upcoming', lang)}</div>
                    {waitingTickets.slice(0, 8).map(tk => {
                      const cat = state.categories.find(c => c.id === tk.categoryId)
                      return (
                        <div key={tk.number} className="dsp-spot-q-row">
                          <span className="dsp-spot-q-bar" style={{ background: cat?.color }} />
                          <span className="dsp-spot-q-num">{(tk.displayNumber || padNumber(tk.number))}</span>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>
            )
          })()}

          {/* Layout: Board — airport/train station departure board style */}
          {layout === 'board' && (
            <div className="dsp-board">
              <div className="dsp-board-header">
                <span className="dsp-board-col">{L('NUMBER')}</span>
                <span className="dsp-board-col">{L('SERVICE')}</span>
                <span className="dsp-board-col">{L('COUNTER')}</span>
                <span className="dsp-board-col">{L('STATUS')}</span>
              </div>
              <div className="dsp-board-body">
                {activeCounters.filter(c => c.currentTicket).map(counter => {
                  const ticket = state.tickets.find(t => t.number === counter.currentTicket)
                  const cat = ticket ? state.categories.find(c => c.id === ticket.categoryId) : null
                  return (
                    <motion.div key={counter.id} className="dsp-board-row dsp-board-row--serving"
                      initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} layout>
                      <span className="dsp-board-cell dsp-board-num">
                        {(ticket.displayNumber || padNumber(ticket.number))}
                        {ticket.notes && (
                          <span style={{ display: 'block', fontSize: '0.45em', fontWeight: 500, color: 'var(--gray-1)', marginTop: 4, fontFamily: 'var(--font)' }}>
                            {ticket.notes}
                          </span>
                        )}
                      </span>
                      <span className="dsp-board-cell" style={{ color: ink(cat?.color) }}>{cat?.name || '—'}</span>
                      <span className="dsp-board-cell">{roomLabel(counter.name, lang)}</span>
                      <span className="dsp-board-cell dsp-board-status--now">{L('NOW')}</span>
                    </motion.div>
                  )
                })}
                {waitingTickets.slice(0, 12).map((tk, idx) => {
                  const cat = state.categories.find(c => c.id === tk.categoryId)
                  return (
                    <motion.div key={tk.number} className="dsp-board-row"
                      initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: idx * 0.04 }}>
                      <span className="dsp-board-cell dsp-board-num">
                        {(tk.displayNumber || padNumber(tk.number))}
                        {tk.notes && (
                          <span style={{ display: 'block', fontSize: '0.45em', fontWeight: 500, color: 'var(--gray-2)', marginTop: 4, fontFamily: 'var(--font)' }}>
                            {tk.notes}
                          </span>
                        )}
                      </span>
                      <span className="dsp-board-cell" style={{ color: ink(cat?.color) }}>{cat?.name || '—'}</span>
                      <span className="dsp-board-cell">—</span>
                      <span className="dsp-board-cell dsp-board-status--wait">{L('WAIT')}</span>
                    </motion.div>
                  )
                })}
              </div>
            </div>
          )}

          {/* Layout: News — TV news channel */}
          {layout === 'news' && (() => {
            const serving = activeCounters.filter(c => c.currentTicket)
            const main = serving[serving.length - 1]
            const mainTk = main ? state.tickets.find(t => t.number === main.currentTicket) : null
            return (
              <div className="dsp-news">
                <div className="dsp-news-main">
                  <div className="dsp-news-badge">{L('LIVE')}</div>
                  <div className="dsp-news-now">{t('nowServing', lang)}</div>
                  <div className="dsp-news-num">{mainTk ? (mainTk.displayNumber || padNumber(mainTk.number)) : '—'}</div>
                  {main && <div className="dsp-news-counter">{roomLabel(main.name, lang)}</div>}
                </div>
                <div className="dsp-news-sidebar">
                  <div className="dsp-news-side-title">{t('upcoming', lang)}</div>
                  {waitingTickets.slice(0, 6).map(tk => {
                    const cat = state.categories.find(c => c.id === tk.categoryId)
                    return (
                      <div key={tk.number} className="dsp-news-side-row">
                        <span className="dsp-news-side-num">{(tk.displayNumber || padNumber(tk.number))}</span>
                        {cat && <span style={{ color: ink(cat.color), fontSize: 11 }}>{categoryLabel(cat, lang)}</span>}
                      </div>
                    )
                  })}
                </div>
                <div className="dsp-news-stats">
                  <span>{L('Waiting: {n}', { n: totalWaiting })}</span>
                  <span>{L('Served: {n}', { n: servedTickets.length })}</span>
                  <span>{L('Counters: {n}', { n: activeCounters.length })}</span>
                </div>
              </div>
            )
          })()}

          {/* Floor map */}
          {state.settings.floorMapEnabled && (
            <div className="dsp-floor">
              <div className="dsp-floor-label">{t('floorMap', lang)}</div>
              <div className="dsp-floor-grid">
                {state.counters.filter(c => c.status === 'open').map(c => (
                  <div key={c.id} className={`dsp-floor-counter ${c.currentTicket ? 'dsp-floor-counter--active' : ''}`}>
                    <span className="dsp-floor-name">{roomLabel(c.name, lang)}</span>
                    {c.currentTicket && (
                      <span className="dsp-floor-num">{state.tickets.find(tk => tk.number === c.currentTicket)?.displayNumber || padNumber(c.currentTicket)}</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Bottom */}
          <div className="dsp-bottom">
            <div className="dsp-meta">
              {/* Clock + Weather inline */}
              <div className="dsp-info-block">
                {weather && (
                  <>
                    <span className="dsp-weather-icon">{weather.icon}</span>
                    <span className="dsp-weather-temp">{weather.temp}{weather.unit}</span>
                    <div className="dsp-stat-sep" />
                  </>
                )}
                <div className="dsp-clock-inline">
                  <span className="dsp-clock-time">{clockStr}</span>
                  <span className="dsp-clock-date">{dateStr}</span>
                </div>
              </div>

              <div style={{ flex: 1 }} />

              <div className="dsp-stat">
                <span className="dsp-stat-val">{totalWaiting}</span>
                <span className="dsp-stat-label">{t('waiting', lang)}</span>
              </div>
              <div className="dsp-stat-sep" />
              <div className="dsp-stat">
                <span className="dsp-stat-val">{state.nextTicketNumber - 1}</span>
                <span className="dsp-stat-label">{t('issued', lang)}</span>
              </div>
            </div>

            {/* Upcoming with progress bars */}
            {waitingTickets.length > 0 && (
              <div className="dsp-section">
                <div className="dsp-section-label">{t('upcoming', lang)}</div>
                <div className="dsp-section-row">
                  {waitingTickets.slice(0, 8).map((tk, idx) => {
                    const c = state.categories.find(cat => cat.id === tk.categoryId)
                    const progress = Math.max(5, Math.min(95, 100 - (idx / Math.max(waitingTickets.length, 1)) * 100))
                    return (
                      <div key={tk.number} className="dsp-upcoming-chip" style={{ borderLeftColor: c?.color }}>
                        <span className="dsp-upcoming-num">{(tk.displayNumber || padNumber(tk.number))}</span>
                        <div className="dsp-progress-bar">
                          <div className="dsp-progress-fill" style={{ width: `${progress}%`, background: c?.color }} />
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {servedTickets.length > 0 && (
              <div className="dsp-section">
                <div className="dsp-section-label" style={{ color: 'var(--gray-3)' }}>{t('served', lang)}</div>
                <div className="dsp-section-row">
                  {servedTickets.slice(0, 10).map(tk => (
                    <span key={tk.number} className="dsp-served-chip">{(tk.displayNumber || padNumber(tk.number))}</span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <button className={`dsp-fs no-print ${isFs ? 'dsp-fs--active' : ''}`} onClick={toggleFs} aria-label={L('Fullscreen')}>
        {isFs ? (
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M5 2v3H2M11 2v3h3M5 14v-3H2M11 14v-3h3" /></svg>
        ) : (
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" /></svg>
        )}
      </button>
    </div>
  )
}
