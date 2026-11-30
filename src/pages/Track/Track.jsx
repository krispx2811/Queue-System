import { useState, useEffect, useRef, useCallback } from 'react'
import { useParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { useSocket } from '../../context/SocketContext'
import { padNumber } from '../../utils/formatters'
import { playChime } from '../../utils/sounds'
import { t, roomLabel } from '../../utils/i18n'
import './Track.css'

export default function Track() {
  const { code } = useParams()
  const { emit, state } = useSocket()
  const lang = state.settings.uiLang || 'en'
  const other = lang === 'ar' ? 'en' : 'ar' // patients may read either, so show both
  const otherClass = other === 'ar' ? 'ar' : 'trk-en'
  const [input, setInput] = useState(code || '')
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const prevPositionRef = useRef(null)

  const codeRef = useRef('')

  const lookup = useCallback(async (value) => {
    if (!value) return
    setLoading(true)
    const data = await emit('track:lookup', { code: value })
    setLoading(false)
    if (data?.error) return
    codeRef.current = data?.ticket ? value : ''
    setResult(data?.ticket ? data : { ticket: null })
  }, [emit])

  // Auto-lookup if URL param
  useEffect(() => {
    if (code) lookup(code)
  }, [code, lookup])

  // Auto-refresh every 10s
  const tracking = !!result?.ticket
  useEffect(() => {
    if (!tracking) return
    const i = setInterval(() => lookup(codeRef.current), 10000)
    return () => clearInterval(i)
  }, [tracking, lookup])

  // Sound when position changes (getting closer or it's your turn)
  useEffect(() => {
    if (!result?.ticket) return
    const pos = result.position
    if (prevPositionRef.current !== null && pos < prevPositionRef.current) {
      if (result.ticket.status === 'serving' || pos <= 2) {
        playChime('bell', 1)
      } else {
        playChime('ding', 0.5)
      }
    }
    prevPositionRef.current = pos
  }, [result?.position, result?.ticket?.status])

  const handleSubmit = (e) => {
    e.preventDefault()
    lookup(input)
  }

  return (
    <div className="trk">
      {/* Standalone view — patients reach this via QR scan from their printed
          ticket. No back-link or other nav so they can't drift onto operator
          pages and accidentally mess things up. */}
      <div className="trk-bg" />

      <div className="trk-content">
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
          <h1 className="trk-title">{t('trackTitle', lang)}</h1>
          <p className={`trk-sub ${otherClass}`}>{t('trackTitle', other)}</p>

          <form className="trk-form" onSubmit={handleSubmit}>
            <input
              className="trk-input"
              type="text"
              autoCapitalize="characters"
              autoComplete="off"
              maxLength={12}
              placeholder={t('enterCode', lang)}
              aria-label={t('enterCode', lang)}
              spellCheck={false}
              dir="ltr"
              value={input}
              onChange={e => setInput(e.target.value)}
            />
            <button className="trk-submit" type="submit" disabled={!input}>
              {loading && !result ? '…' : t('track', lang)}
            </button>
          </form>
        </motion.div>

        {!result && (
          <p className="trk-tip">{t('codeTip', lang)}<br /><span className={otherClass}>{t('codeTip', other)}</span></p>
        )}

        {result && (
          <motion.div
            className="trk-result"
            aria-live="polite"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
          >
            {!result.ticket ? (
              <div className="trk-notfound">
                <p>{t('notFound', lang)}</p>
                <p className={otherClass}>{t('notFound', other)}</p>
              </div>
            ) : result.ticket.status === 'served' ? (
              <div className="trk-status trk-status--served">
                <div className="trk-status-icon">✓</div>
                <h2><bdi>{result.ticket.displayNumber || padNumber(result.ticket.number)}</bdi> — {t('served', lang)}</h2>
                <p className={otherClass}>{t('served', other)}</p>
              </div>
            ) : result.ticket.status === 'serving' ? (
              <div className="trk-status trk-status--serving">
                <div className="trk-status-icon trk-status-icon--pulse">!</div>
                <h2><bdi>{result.ticket.displayNumber || padNumber(result.ticket.number)}</bdi> — {t('yourTurn', lang)}</h2>
                <p className={otherClass}>{t('yourTurn', other)}</p>
                <p className="trk-counter">{result.counterName ? t('goToCounter', lang, { counter: roomLabel(result.counterName, lang) }) : t('goToAssigned', lang)}</p>
              </div>
            ) : result.ticket.status === 'held' ? (
              <div className="trk-status">
                <h2><bdi>{result.ticket.displayNumber || padNumber(result.ticket.number)}</bdi></h2>
                <p>{t('ticketHeld', lang)}</p>
                <p className={otherClass}>{t('ticketHeld', other)}</p>
              </div>
            ) : result.ticket.status === 'skipped' ? (
              <div className="trk-status trk-status--skipped">
                <div className="trk-status-icon">✕</div>
                <h2><bdi>{result.ticket.displayNumber || padNumber(result.ticket.number)}</bdi> — {t('skipped', lang)}</h2>
                <p className={otherClass}>{t('skipped', other)}</p>
              </div>
            ) : (
              <div className="trk-status trk-status--waiting">
                <div className="trk-pos-num">{result.position}</div>
                <div className="trk-pos-label">{t('positionInQueue', lang)}</div>
                <div className={`trk-pos-label ${otherClass}`}>{t('positionInQueue', other)}</div>

                <div className="trk-wait-grid">
                  <div className="trk-wait-item">
                    <span className="trk-wait-val">{result.ticket.displayNumber || `#${padNumber(result.ticket.number)}`}</span>
                    <span className="trk-wait-label">{t('yourNumber', lang)}</span>
                  </div>
                  <div className="trk-wait-sep" />
                  <div className="trk-wait-item">
                    <span className="trk-wait-val">{result.estimatedWait ? t('about', lang, { n: result.estimatedWait }) : t('youAreNext', lang)}</span>
                    <span className="trk-wait-label">{t('estWait', lang)}</span>
                  </div>
                </div>

                {/* Stage progress for multi-stage tickets */}
                {(() => {
                  const cat = state.categories.find(c => c.id === result.ticket.categoryId)
                  const stages = cat?.stages || []
                  if (stages.length <= 1) return null
                  const current = result.ticket.currentStage || 0
                  return (
                    <div className="trk-stages">
                      <div className="trk-stages-label">{t('journey', lang)}</div>
                      <div className="trk-stages-list">
                        {stages.map((s, i) => (
                          <div key={s.id} className={`trk-stage ${i < current ? 'trk-stage--done' : ''} ${i === current ? 'trk-stage--current' : ''}`}>
                            <div className="trk-stage-dot">{i < current ? '✓' : i + 1}</div>
                            <span className="trk-stage-name">{roomLabel(s.name, lang)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                })()}

                <p className="trk-auto">{t('autoRefresh', lang)}</p>
              </div>
            )}
          </motion.div>
        )}
      </div>
    </div>
  )
}
