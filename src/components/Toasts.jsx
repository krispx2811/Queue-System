import { motion, AnimatePresence } from 'framer-motion'
import './Toasts.css'

const ICONS = {
  ok: 'M3 8.5l3 3 7-7',
  error: 'M8 4v5M8 11.5v.5',
  info: 'M8 7v5M8 4v.5',
}

// Short confirmations in the corner. Errors stay longer and are read out at
// once by screen readers; everything else waits its turn.
export default function Toasts({ toasts, onClose, closeLabel }) {
  return (
    <div className="toasts no-print">
      <AnimatePresence initial={false}>
        {toasts.map(t => (
          <motion.div key={t.id} layout className={`toast toast--${t.type}`} role={t.type === 'error' ? 'alert' : 'status'}
            initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 40 }} transition={{ duration: 0.2 }}>
            <svg className="toast-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d={ICONS[t.type]} />
            </svg>
            <span className="toast-text">{t.text}</span>
            {t.action && (
              <button className="toast-action" onClick={() => { t.action.run(); onClose(t.id) }}>{t.action.label}</button>
            )}
            <button className="toast-close" aria-label={closeLabel} onClick={() => onClose(t.id)}>×</button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
