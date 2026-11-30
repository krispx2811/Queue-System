// Keeps admin-chosen colors readable. Category and accent colors are picked by
// people, so text drawn in them may need darkening or lightening.
let theme = 'light'
export const setInkTheme = t => { theme = t === 'dark' ? 'dark' : 'light' }

function parse(hex) {
  let h = String(hex || '').replace('#', '')
  if (h.length === 3) h = h.split('').map(c => c + c).join('')
  return /^[0-9a-f]{6}$/i.test(h) ? [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)) : null
}
const toHex = rgb => '#' + rgb.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')

function luminance(rgb) {
  const [r, g, b] = rgb.map(v => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrast(a, b) {
  const [x, y] = [luminance(parse(a)), luminance(parse(b))].sort((m, n) => n - m)
  return (x + 0.05) / (y + 0.05)
}

// Move `hex` toward black or white until it has `ratio` contrast on `background`.
export function readableOn(hex, background, ratio = 4.5) {
  const rgb = parse(hex)
  const bg = parse(background)
  if (!rgb || !bg) return hex
  const target = luminance(bg) > 0.4 ? [0, 0, 0] : [255, 255, 255]
  for (let step = 0; step <= 1; step += 0.05) {
    const mixed = toHex(rgb.map((v, i) => v + (target[i] - v) * step))
    if (contrast(mixed, background) >= ratio) return mixed
  }
  return toHex(target)
}

// Text in a category color, on the app's own surfaces.
export const ink = hex => hex && readableOn(hex, theme === 'dark' ? '#19191f' : '#f0f0f2')
// Text in a category color on the printed ticket, which is always light.
export const inkOnPaper = hex => hex && readableOn(hex, '#fafafa')
