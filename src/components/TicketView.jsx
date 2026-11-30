import { motion } from 'framer-motion'
import { QRCodeSVG } from 'qrcode.react'
import { padNumber, formatTime, formatDate } from '../utils/formatters'
import { t, categoryLabel } from '../utils/i18n'
import './TicketView.css'

function Row({ en, ar, children }) {
  return (
    <div className="tkt-row">
      <span lang="en">{en}</span>
      <span>{children}</span>
      <span className="ar" lang="ar">{ar}</span>
    </div>
  )
}

// Always printed in both languages, whatever the interface language is.
export default function TicketView({ ticket, categories, lang = 'en', onPrint, onClose }) {
  const cat = categories.find(c => c.id === ticket.categoryId)
  const code = `${ticket.trackCode.slice(0, 4)}-${ticket.trackCode.slice(4)}`
  const trackUrl = `${window.location.origin}/track/${ticket.trackCode}`

  return (
    <motion.div className="tkt-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <motion.div
        className="tkt"
        role="dialog"
        aria-modal="true"
        aria-label={ticket.displayNumber}
        initial={{ y: 60 }}
        animate={{ y: 0 }}
        exit={{ y: 60 }}
        transition={{ type: 'spring', stiffness: 260, damping: 28 }}
      >
        <div className="tkt-body">
          {cat && (
            <div className="tkt-visit">
              <span lang="en">{cat.name}</span>
              {cat.nameAr && <span className="ar" lang="ar">{categoryLabel(cat, 'ar')}</span>}
            </div>
          )}

          <div className="tkt-num">{ticket.displayNumber || padNumber(ticket.number)}</div>

          <div className="tkt-rows">
            <Row en="Position" ar="الترتيب">{ticket.position || 1}</Row>
            <Row en="Wait" ar="الانتظار">
              {ticket.estimatedWait ? <bdi dir="ltr">{ticket.estimatedWait} min</bdi> : t('youAreNext', lang)}
            </Row>
            <Row en="Time" ar="الوقت"><bdi>{formatTime(ticket.createdAt)}</bdi></Row>
            <Row en="Date" ar="التاريخ"><bdi>{formatDate(ticket.createdAt)}</bdi></Row>
          </div>

          <div className="tkt-track">
            <QRCodeSVG value={trackUrl} size={124} bgColor="#ffffff" fgColor="#000000" level="M" />
            <div className="tkt-track-text">
              <span lang="en">Scan to follow your turn</span>
              <span className="ar" lang="ar">امسح الرمز لمتابعة دورك</span>
              <span className="tkt-code">{code}</span>
            </div>
          </div>

          <div className="tkt-foot">
            <span lang="en">Please wait until your number is called.</span>
            <span className="ar" lang="ar">يرجى الانتظار حتى يتم نداء رقمك.</span>
          </div>
        </div>

        <div className="tkt-actions no-print">
          <button className="tkt-btn tkt-btn--print" onClick={onPrint} autoFocus>{t('print', lang)}</button>
          <button className="tkt-btn" onClick={onClose}>{t('done', lang)}</button>
        </div>
      </motion.div>
    </motion.div>
  )
}
