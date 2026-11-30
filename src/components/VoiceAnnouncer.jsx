import { useEffect, useRef } from 'react'
import { useSocket } from '../context/SocketContext'
import { playChime } from '../utils/sounds'
import { LANGUAGES } from '../utils/i18n'
import { pieces } from '../utils/announce'
import { speakAnnouncement, stopAll } from '../hooks/useVoice'

const SUPPORTED_LANGS = new Set(LANGUAGES.map(l => l.code))
export default function VoiceAnnouncer() {
  const { state, announced } = useSocket()
  const queueRef = useRef([])
  const busyRef = useRef(false)
  const seenRef = useRef(new Set())
  const settingsRef = useRef(state.settings)
  useEffect(() => { settingsRef.current = state.settings }, [state.settings])

  useEffect(() => {
    if (!announced) return
    const key = `${announced.ticketNumber}-${announced.action}-${announced.counterId}-${announced.at || ''}`
    if (seenRef.current.has(key)) return
    seenRef.current.add(key)
    if (seenRef.current.size > 200) seenRef.current = new Set([...seenRef.current].slice(-100))

    queueRef.current.push({ ...announced, category: state.categories.find(c => c.id === announced.categoryId) })

    const run = async () => {
      if (busyRef.current) return
      busyRef.current = true
      while (queueRef.current.length) {
        const item = queueRef.current.shift()
        const settings = settingsRef.current
        const { soundTheme = 'doorbell', languages = ['en', 'ar'], volume = 0.8, voiceTexts } = settings
        const parts = languages.filter(l => SUPPORTED_LANGS.has(l)).map(lang => ({
          lang,
          texts: pieces({ ...item, lang, voiceTexts }).map(p => p.text),
          instead: item.action === 'recall' ? pieces({ ...item, action: 'next', lang, voiceTexts }).map(p => p.text) : null,
        }))
        if (!parts.length) continue
        try {
          stopAll()
          await playChime(soundTheme, volume)
          await new Promise(r => setTimeout(r, 500))
          await speakAnnouncement(parts, settings)
          if (queueRef.current.length) await new Promise(r => setTimeout(r, 600))
        } catch (e) {
          console.error('Voice announcement failed:', e)
        }
      }
      busyRef.current = false
    }
    run()
    // Only a new announcement should speak, not a change of categories.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [announced])

  return null
}
