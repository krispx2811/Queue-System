import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useSocket } from '../context/SocketContext'
import { hasRole } from '../utils/roles'
import { L } from '../utils/staffText'
import '../pages/Admin/Admin.css'

// Shows a sign-in form until the server says this browser has the role.
// This only decides what to draw: the server withholds the data and refuses
// the actions regardless of what happens here.
export default function RequireRole({ role, title, hint, children }) {
  const { state, login } = useSocket()
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  if (hasRole(state.role, role)) return children

  const submit = async (e) => {
    e.preventDefault()
    if (!password || busy) return
    setBusy(true)
    const res = await login(password)
    setBusy(false)
    setPassword('')
    if (res.error) setError(res.error)
    else if (!hasRole(res.role, role)) setError(L('This page needs the {role} password.', { role: L(role) }))
  }

  return (
    <div className="adm">
      <div className="adm-join">
        <Link to="/" className="adm-back-link">{L('← Back')}</Link>
        <h1 className="adm-join-title">{L(title || 'Staff Access')}</h1>
        <p className="adm-join-sub">{L(hint || 'Enter your password to continue')}</p>
        <form className="adm-join-form" style={{ marginTop: 24 }} onSubmit={submit}>
          <input
            className="adm-input"
            type="password"
            placeholder={L('Password…')}
            autoComplete="current-password"
            aria-label={L('Password')}
            value={password}
            onChange={e => { setPassword(e.target.value); setError('') }}
            autoFocus
          />
          <button className="adm-join-btn" type="submit" disabled={!password || busy}>
            {busy ? L('Checking…') : L('Continue')}
          </button>
        </form>
        {error && (
          <p role="alert" style={{ color: 'var(--red)', fontSize: 12, marginTop: 8, textAlign: 'center' }}>{error}</p>
        )}
      </div>
    </div>
  )
}
