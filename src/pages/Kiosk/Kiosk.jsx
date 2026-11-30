import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence } from 'framer-motion'
import { useSocket } from '../../context/SocketContext'
import TicketView from '../../components/TicketView'
import { t, categoryLabel } from '../../utils/i18n'
import { readableOn } from '../../utils/color'
import './Kiosk.css'

function BackLink({ lang }) {
  return (
    <Link to="/" className="ksk-back no-print" aria-label={t('back', lang)}>
      <svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M10 3L5 8l5 5"/></svg>
    </Link>
  )
}

// Patients read either language, so both are always shown. English starts from
// the left edge and Arabic from the right, whatever the interface language is.
function Both({ en, ar, className }) {
  return (
    <span className={`ksk-both ${className || ''}`}>
      <span className="ksk-en" lang="en">{en}</span>
      {ar && ar !== en && <span className="ar" lang="ar">{ar}</span>}
    </span>
  )
}

const waitText = (wait, lang) => (wait.estWaitMin ? t('about', lang, { n: wait.estWaitMin }) : t('noWait', lang))

export default function Kiosk() {
  const { state, emit } = useSocket()
  const [ticket, setTicket] = useState(null)
  const [taking, setTaking] = useState(null) // category being requested
  const [waits, setWaits] = useState({})
  const lang = state.settings.uiLang || 'en'

  useEffect(() => {
    const load = () => emit('kiosk:categoryWaits', {}).then(w => { if (w && !w.error) setWaits(w) })
    load()
    const i = setInterval(load, 15000)
    return () => clearInterval(i)
  }, [emit, ticket])

  useEffect(() => {
    if (!ticket) return
    // 60s gives the patient time to print, take the ticket and walk away before
    // the kiosk resets for the next person.
    const timer = setTimeout(() => setTicket(null), 60000)
    return () => clearTimeout(timer)
  }, [ticket])

  const handleTake = async (categoryId) => {
    if (taking) return // a second tap must not issue a second ticket
    setTaking(categoryId)
    const result = await emit('ticket:take', { categoryId })
    setTaking(null)
    if (result && !result.error) setTicket(result)
  }

  const logo = state.settings.logoUrl && <img src={state.settings.logoUrl} className="ksk-logo" alt="" />

  if (state.counters.every(c => c.status === 'closed')) {
    return (
      <div className="ksk">
        <BackLink lang={lang} />
        <main className="ksk-closed">
          {logo}
          <h1><Both en={t('serviceClosed', 'en')} ar={t('serviceClosed', 'ar')} /></h1>
          <p><Both en={t('comeBackLater', 'en')} ar={t('comeBackLater', 'ar')} /></p>
        </main>
      </div>
    )
  }

  return (
    <div className="ksk">
      <header className="ksk-head no-print">
        <BackLink lang={lang} />
        <div className="ksk-ask">
          <h1><Both en={t('kioskAsk', 'en')} ar={t('kioskAsk', 'ar')} /></h1>
          <p><Both en={t('kioskTap', 'en')} ar={t('kioskTap', 'ar')} /></p>
        </div>
        {logo}
      </header>

      <main className="ksk-panels no-print" style={{ '--cols': Math.min(state.categories.length, 4) }}>
        {state.categories.map(cat => {
          const wait = waits[cat.id]
          return (
            <button
              key={cat.id}
              className={`ksk-panel ${taking === cat.id ? 'ksk-panel--taking' : ''}`}
              style={{ background: readableOn(cat.color, '#ffffff', 5) }}
              onClick={() => handleTake(cat.id)}
              disabled={!!taking}
            >
              {/* The same letter is printed on the ticket and shown on the TV. */}
              <span className="ksk-letter" aria-hidden="true">{cat.prefix || cat.name.charAt(0)}</span>
              <Both className="ksk-name" en={cat.name} ar={categoryLabel(cat, 'ar')} />
              {wait && (
                <span className="ksk-wait">
                  <Both en={waitText(wait, 'en')} ar={waitText(wait, 'ar')} />
                  {wait.waiting > 0 && (
                    <Both className="ksk-ahead" en={t('peopleWaiting', 'en', { n: wait.waiting })} ar={t('peopleWaiting', 'ar', { n: wait.waiting })} />
                  )}
                </span>
              )}
            </button>
          )
        })}
      </main>

      <AnimatePresence>
        {ticket && (
          <TicketView
            ticket={ticket}
            lang={lang}
            categories={state.categories}
            onPrint={() => window.print()}
            onClose={() => setTicket(null)}
          />
        )}
      </AnimatePresence>
    </div>
  )
}
