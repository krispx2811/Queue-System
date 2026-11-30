// Sliding-window rate limiter kept in memory.
export class RateLimiter {
  constructor(max, windowMs) {
    this.max = max
    this.windowMs = windowMs
    this.hits = new Map()
    setInterval(() => { for (const k of [...this.hits.keys()]) this.recent(k) }, Math.max(windowMs, 10_000)).unref()
  }

  recent(key) {
    const cutoff = Date.now() - this.windowMs
    const list = (this.hits.get(key) || []).filter(t => t > cutoff)
    if (list.length) this.hits.set(key, list)
    else this.hits.delete(key)
    return list
  }

  blocked(key) { return this.recent(key).length >= this.max }

  // Counts the attempt and returns true when it is allowed.
  take(key) {
    const list = this.recent(key)
    if (list.length >= this.max) return false
    list.push(Date.now())
    this.hits.set(key, list)
    return true
  }

  // Gives back the most recent attempt.
  refund(key) { this.hits.get(key)?.pop() }
}

// One home or phone usually holds a whole IPv6 /64, so limit by that block.
export function ipKey(ip) {
  if (!ip.includes(':')) return ip
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)
  if (mapped) return mapped[1]
  const [head, tail = ''] = ip.split('%')[0].toLowerCase().split('::')
  const left = head ? head.split(':') : []
  const right = ip.includes('::') && tail ? tail.split(':') : []
  const full = [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right]
  return full.slice(0, 4).map(p => p.replace(/^0+(?=.)/, '')).join(':') + '::/64'
}
