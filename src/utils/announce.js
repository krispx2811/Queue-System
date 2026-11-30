// What is said when a patient is called. Used by the TV (to speak it) and by the
// server (to prepare the recordings when the ticket is taken).
import { t, translateRoom, categoryLabel } from './i18n.js'

const BASE_KEY = { recall: 'voiceRecall', advance: 'voiceAdvance', next: 'voiceNowServing' }

// Returns short pieces such as ["Now serving New Visit,", "number 5,", "at Reception 1."].
// Each piece is recorded once and reused, so a recall plays the very same
// recordings as the call. `room` marks the piece that names the room.
export function pieces({ action, lang, ticketNumber, counterName = '', stageName = '', category, voiceTexts }) {
  const values = {
    // Arabic digits, so the voice does not read them in English
    n: lang === 'ar' ? String(ticketNumber).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[d]) : String(ticketNumber),
    counter: translateRoom(counterName, lang),
    stage: translateRoom(stageName, lang),
    category: categoryLabel(category, lang),
  }
  // Admins can replace the wording in Settings, Sound & Voice. Empty = built-in.
  const custom = voiceTexts?.[action]?.[lang]?.trim()
  const template = custom || t((BASE_KEY[action] || BASE_KEY.next) + (values.category ? 'Cat' : ''), lang)

  // Cut after every placeholder; what follows the last one is a piece of its own.
  const list = template.match(/[^{]*\{\w+\}|[^{]+$/g) || [template]
  return list
    .map(part => ({
      text: part.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '').replace(/^[\s,،.؛]+|[\s,،.؛]+$/g, '').trim(),
      room: /\{(counter|stage)\}/.test(part),
    }))
    .filter(p => p.text)
    // A comma keeps the voice up, a full stop lets it come down.
    .map((p, i, all) => ({ ...p, text: p.text + (i === all.length - 1 ? '.' : lang === 'ar' ? '،' : ',') }))
}
