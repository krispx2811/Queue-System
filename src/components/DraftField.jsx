import { useState } from 'react'

// A text box that keeps what you type locally and saves when you leave it (or
// press Enter in a one-line box). Saving on every keystroke would fight with
// the server, which trims and checks each value.
export default function DraftField({ value, onSave, multiline = false, ...props }) {
  const [draft, setDraft] = useState(null) // null = not editing
  const current = value ?? ''

  const commit = () => {
    if (draft !== null && draft.trim() !== String(current)) onSave(draft.trim())
    setDraft(null)
  }

  const shared = {
    ...props,
    value: draft ?? current,
    onFocus: () => setDraft(String(current)),
    onChange: e => setDraft(e.target.value),
    onBlur: commit,
  }
  if (multiline) return <textarea {...shared} />
  return (
    <input
      {...shared}
      onKeyDown={e => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') { const el = e.currentTarget; setDraft(null); setTimeout(() => el.blur()) }
      }}
    />
  )
}
