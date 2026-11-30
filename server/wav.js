// Just enough audio handling to join spoken pieces: 16-bit mono PCM in, WAV out.

// Accepts a WAV file or raw PCM and returns { rate, pcm }.
export function readAudio(buffer, mime) {
  if (buffer.length > 44 && buffer.toString('latin1', 0, 4) === 'RIFF') {
    let rate = 24000
    for (let at = 12; at + 8 <= buffer.length;) {
      const id = buffer.toString('latin1', at, at + 4)
      const size = Math.min(buffer.readUInt32LE(at + 4), buffer.length - at - 8)
      if (id === 'fmt ') {
        if (buffer.readUInt16LE(at + 8) !== 1 || buffer.readUInt16LE(at + 10) !== 1 || buffer.readUInt16LE(at + 22) !== 16) throw new Error('unexpected audio format')
        rate = buffer.readUInt32LE(at + 12)
      }
      if (id === 'data') return { rate, pcm: buffer.subarray(at + 8, at + 8 + (size & ~1)) }
      at += 8 + size + (size & 1)
    }
    throw new Error('no audio in file')
  }
  const rate = Number(/rate=(\d+)/.exec(mime || '')?.[1]) || 24000
  return { rate, pcm: buffer.subarray(0, buffer.length & ~1) }
}

// Cuts silence from both ends, keeping a breath so words are not clipped.
export function trim({ rate, pcm }, threshold = 400) {
  const n = pcm.length / 2
  let first = 0
  let last = n - 1
  while (first < n && Math.abs(pcm.readInt16LE(first * 2)) < threshold) first++
  if (first === n) throw new Error('silent audio')
  while (last > first && Math.abs(pcm.readInt16LE(last * 2)) < threshold) last--
  const pad = Math.round(rate * 0.06)
  return { rate, pcm: pcm.subarray(Math.max(0, first - pad) * 2, Math.min(n, last + pad + 1) * 2) }
}

export function joinToWav(clips, gapSeconds = 0.06) {
  const { rate } = clips[0]
  if (clips.some(c => c.rate !== rate)) throw new Error('mixed sample rates')
  const gap = Buffer.alloc(Math.round(rate * gapSeconds) * 2)
  const pcm = Buffer.concat(clips.flatMap((c, i) => (i ? [gap, c.pcm] : [c.pcm])))
  const head = Buffer.alloc(44)
  head.write('RIFF', 0, 'latin1'); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8, 'latin1')
  head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22)
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34)
  head.write('data', 36, 'latin1'); head.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([head, pcm])
}
