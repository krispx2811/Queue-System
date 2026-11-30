import { createContext, useCallback, useContext, useEffect, useState, useRef } from 'react'
import { io } from 'socket.io-client'
import { isRTL } from '../utils/i18n'
import { setInkTheme } from '../utils/color'
import { L, setStaffLang } from '../utils/staffText'
import Toasts from '../components/Toasts'

const Ctx = createContext(null)

function LicenseGate({ emit, onActivated }) {
  const [key, setKey] = useState('')
  const [error, setError] = useState(false)
  const [loading, setLoading] = useState(false)

  const handleActivate = async () => {
    if (!key.trim()) return
    setLoading(true)
    setError(false)
    const valid = await emit('license:activate', { key: key.trim() })
    setLoading(false)
    if (valid === true) {
      onActivated()
    } else {
      setError(true)
    }
  }

  return (
    <div style={{
      height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'var(--bg)', fontFamily: 'var(--font)',
    }}>
      <div style={{
        background: 'var(--bg-raised)', border: '1px solid var(--border)',
        borderRadius: 20, padding: '40px 36px', maxWidth: 400, width: '90%', textAlign: 'center',
      }}>
        <div style={{
          width: 56, height: 56, borderRadius: 14, background: 'var(--blue-solid)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          margin: '0 auto 20px', fontSize: 24, fontWeight: 800, color: '#fff',
          fontFamily: 'var(--font-mono)',
        }}>Q</div>
        <h1 style={{ fontSize: 22, fontWeight: 800, color: 'var(--white)', marginBottom: 6 }}>
          Queue System
        </h1>
        <p style={{ fontSize: 13, color: 'var(--gray-2)', marginBottom: 24, lineHeight: 1.5 }}>
          Enter your license key to activate
        </p>

        <input
          type="text"
          value={key}
          onChange={e => { setKey(e.target.value); setError(false) }}
          onKeyDown={e => e.key === 'Enter' && handleActivate()}
          placeholder="QS2...."
          autoFocus
          style={{
            width: '100%', padding: '12px 14px', borderRadius: 10,
            background: 'var(--bg-surface)', border: `1px solid ${error ? 'var(--red)' : 'var(--border)'}`,
            color: 'var(--white)', fontSize: 15, fontFamily: 'var(--font-mono)',
            fontWeight: 600, textAlign: 'center', letterSpacing: '0.05em',
            outline: 'none', marginBottom: 8,
          }}
        />

        {error && (
          <p style={{ fontSize: 12, color: 'var(--red)', marginBottom: 8 }}>
            Invalid license key
          </p>
        )}

        <button
          onClick={handleActivate}
          disabled={loading || !key.trim()}
          style={{
            width: '100%', padding: 13, borderRadius: 10,
            background: 'var(--blue-solid)', color: '#fff',
            fontSize: 15, fontWeight: 700, border: 'none', cursor: 'pointer',
            opacity: loading || !key.trim() ? 0.5 : 1,
            marginTop: 4,
          }}
        >
          {loading ? 'Verifying...' : 'Activate'}
        </button>

        <p style={{ fontSize: 12, color: 'var(--gray-3)', marginTop: 16 }}>
          Paste the full key starting with QS2.
        </p>
      </div>
    </div>
  )
}

export function SocketProvider({ children }) {
  const [state, setState] = useState(null)
  const [announced, setAnnounced] = useState(null)
  const [toasts, setToasts] = useState([])
  const [offline, setOffline] = useState(false)
  const socketRef = useRef(null)

  const closeToast = useCallback(id => setToasts(list => list.filter(t => t.id !== id)), [])

  // notify('Saved') · notify('Skipped', { action: { label: 'Undo', run } }) · notify(msg, { type: 'error' })
  const notify = useCallback((text, { type = 'ok', action } = {}) => {
    const id = Math.random()
    // The same message twice just refreshes; at most three are shown.
    setToasts(list => [...list.filter(t => t.text !== text), { id, text, type, action }].slice(-3))
    setTimeout(() => closeToast(id), action ? 8000 : type === 'error' ? 7000 : 3500)
  }, [closeToast])

  useEffect(() => {
    const socket = io({ transports: ['websocket', 'polling'], tryAllTransports: true })
    socketRef.current = socket
    let retry
    let lost
    let wasLost = false
    socket.on('disconnect', () => { lost = setTimeout(() => { wasLost = true; setOffline(true) }, 2500) })
    socket.on('connect', () => {
      clearTimeout(lost)
      setOffline(false)
      if (wasLost) notify(L('Back online'))
      wasLost = false
    })

    socket.on('state:sync', (data) => {
      // Set before rendering so every screen draws in the right language and colors.
      setStaffLang(data.settings.uiLang)
      setInkTheme(data.settings.theme)
      document.documentElement.lang = data.settings.uiLang || 'en'
      document.documentElement.dir = isRTL(data.settings.uiLang) ? 'rtl' : 'ltr'
      setState(data)
    })
    socket.on('ticket:announced', (data) => setAnnounced(data))
    socket.on('connect_error', () => {
      // socket.io retries network failures itself, but not refusals by the server.
      if (!socket.active) { clearTimeout(retry); retry = setTimeout(() => socket.connect(), 5000) }
    })

    return () => { clearTimeout(retry); clearTimeout(lost); socket.disconnect() }
  }, [notify])

  const emit = useCallback((event, data, timeoutMs = 8000) => {
    return new Promise((resolve) => {
      const sock = socketRef.current
      if (!sock) { resolve(null); return }
      let settled = false
      const finish = (result) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        if (result?.error) notify(L(result.error), { type: 'error' })
        resolve(result)
      }
      const timer = setTimeout(() => finish({ error: 'No answer from the server. Check your connection and try again.' }), timeoutMs)
      sock.emit(event, data ?? {}, finish)
    })
  }, [notify])

  const emitVoid = useCallback((event, data) => { emit(event, data) }, [emit])

  // The session lives in an HttpOnly cookie, which the socket only presents
  // when it connects — so reconnect after it changes.
  const reconnect = useCallback(() => new Promise((resolve) => {
    const sock = socketRef.current
    const timer = setTimeout(resolve, 5000)
    sock.disconnect()
    sock.once('state:sync', () => { clearTimeout(timer); resolve() })
    sock.connect()
  }), [])

  const login = useCallback(async (password) => {
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      })
      const body = await res.json()
      if (!res.ok) return { error: L(body.error || 'Sign in failed') }
      await reconnect()
      notify(L('Signed in'))
      return body
    } catch {
      return { error: L('Cannot reach the server') }
    }
  }, [reconnect, notify])

  // Screens stay signed in: refresh their cookie now and once a day.
  const role = state?.role
  useEffect(() => {
    if (role !== 'screen' && role !== 'kiosk') return
    const renew = () => fetch('/api/session/renew', { method: 'POST' }).catch(() => {})
    renew()
    const i = setInterval(renew, 24 * 3600_000)
    return () => clearInterval(i)
  }, [role])

  const logout = useCallback(async () => {
    try { await fetch('/api/logout', { method: 'POST' }) } catch { /* the cookie expires on its own */ }
    await reconnect()
    notify(L('Signed out'))
  }, [reconnect, notify])

  if (!state) {
    return (
      <div style={{
        height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: 'var(--gray-2)', fontFamily: 'var(--font)', fontSize: '14px',
      }}>
        Connecting...
      </div>
    )
  }

  if (!state.licensed) {
    return <LicenseGate emit={emit} onActivated={() => {}} />
  }

  return (
    <Ctx.Provider value={{ state, announced, emit, emitVoid, login, logout, notify }}>
      {children}
      {offline && <div className="offline" role="alert">{L('Connection lost. Trying to reconnect…')}</div>}
      <Toasts toasts={toasts} onClose={closeToast} closeLabel={L('Close')} />
    </Ctx.Provider>
  )
}

export function useSocket() {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useSocket must be inside SocketProvider')
  return ctx
}
