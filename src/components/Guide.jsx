import { useState } from 'react'
import { Link } from 'react-router-dom'
import { L } from '../utils/staffText'
import './Guide.css'

// Small helpers that explain the app to someone using it for the first time.

const remember = {
  get: key => { try { return localStorage.getItem(key) === '1' } catch { return false } },
  set: key => { try { localStorage.setItem(key, '1') } catch { /* private window: just ask again next time */ } },
}

// Title and one plain sentence at the top of every page.
export function PageHead({ title, text, children }) {
  return (
    <header className="pg-head">
      <div>
        <h1>{L(title)}</h1>
        {text && <p>{L(text)}</p>}
      </div>
      {children}
    </header>
  )
}

export function Empty({ title, text, children }) {
  return (
    <div className="pg-empty">
      <strong>{L(title)}</strong>
      {text && <p>{L(text)}</p>}
      {children}
    </div>
  )
}

// What the operator should do right now.
export function NowCard({ tone = 'info', title, text, children }) {
  return (
    <section className={`now now--${tone}`} aria-live="polite">
      <div>
        <strong>{title}</strong>
        <p>{text}</p>
      </div>
      {children}
    </section>
  )
}

const STEPS = [
  ['Call Next', 'Calls the next patient to your room. Their number is spoken and shown on the TV.'],
  ['Recall', 'Says the same number again if nobody came.'],
  ['Send To…', 'When you are done, choose the next room. The patient goes into that waiting list.'],
  ['Finish', 'The visit is over and the patient can leave. It is at the bottom of Send To…'],
  ['Hold', 'Keeps the patient aside, for example while eye drops work. Press Resume to bring them back.'],
  ['Skip', 'The patient did not come. You can undo it.'],
  ['Transfer', 'Sends the patient straight to another room, or changes the visit type.'],
]

export function HelpPanel({ onClose }) {
  return (
    <div className="help-overlay" onClick={onClose} onKeyDown={e => { if (e.key === 'Escape') onClose() }}>
      <div className="help" role="dialog" aria-modal="true" aria-label={L('How to use this')} onClick={e => e.stopPropagation()}>
        <h2>{L('How to use this')}</h2>
        <p className="help-lead">{L('1. Choose your room. 2. Press Call Next. 3. When you finish, press Send To… and choose where the patient goes.')}</p>
        <dl>
          {STEPS.map(([name, text]) => (
            <div key={name}>
              <dt>{L(name)}</dt>
              <dd>{L(text)}</dd>
            </div>
          ))}
        </dl>
        <p className="help-keys">
          {L('Keyboard shortcuts')}: <kbd>N</kbd> {L('Call Next')} <kbd>R</kbd> {L('Recall')} <kbd>A</kbd> {L('Send To…')} <kbd>H</kbd> {L('Hold')} <kbd>S</kbd> {L('Skip')}
        </p>
        <button className="help-ok" onClick={onClose} autoFocus>{L('Got it')}</button>
      </div>
    </div>
  )
}

// Opens by itself the first time on this computer.
export function useHelp(auto) {
  const [open, setOpen] = useState(() => auto && !remember.get('queueHelpSeen'))
  return {
    open,
    show: () => setOpen(true),
    hide: () => { remember.set('queueHelpSeen'); setOpen(false) },
  }
}

// What is left to set up, worked out from the real state of the system.
export function SetupList({ state }) {
  const [hidden, setHidden] = useState(() => remember.get('queueSetupHidden'))
  const devices = state.devices || { screen: 0, kiosk: 0 }
  const steps = [
    { done: !!state.settings.logoUrl, name: 'Add your logo', text: 'It appears on the kiosk and the TV.', to: '/admin?tab=settings&section=appearance' },
    { done: state.settings.hasNaturalVoice || state.settings.voiceQuality === 'basic', name: 'Choose a voice', text: 'Pick a speaker and press Test Voice.', to: '/admin?tab=settings&section=sound' },
    { done: devices.screen > 0, name: 'Connect the TV', text: 'On the TV, open {address} and sign in with the screen password.', path: '/display' },
    { done: devices.kiosk > 0 || !state.kioskRequiresLogin, name: 'Connect the kiosk', text: 'On the kiosk, open {address} and sign in with the kiosk password.', path: '/kiosk' },
    { done: state.counters.some(c => c.operatorName), name: 'Staff join their rooms', text: 'On each computer, open Operate Counter, choose the room and type a name.', to: '/admin' },
  ]
  const left = steps.filter(s => !s.done).length
  if (hidden || left === 0) return null

  return (
    <section className="setup">
      <div className="setup-head">
        <h2>{L('Get your clinic ready')}</h2>
        <span>{L('{done} of {total} done', { done: steps.length - left, total: steps.length })}</span>
        <button onClick={() => { remember.set('queueSetupHidden'); setHidden(true) }}>{L('Hide')}</button>
      </div>
      <ul>
        {steps.map(s => (
          <li key={s.name} className={s.done ? 'done' : ''}>
            <span className="setup-mark" aria-hidden="true">{s.done ? '✓' : ''}</span>
            <div>
              <strong>{L(s.name)}</strong>
              <p>{L(s.text, { address: s.path ? window.location.host + s.path : '' })}</p>
            </div>
            {!s.done && s.to && <Link to={s.to}>{L('Open')}</Link>}
          </li>
        ))}
      </ul>
    </section>
  )
}
