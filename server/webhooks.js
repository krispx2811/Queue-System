// Outgoing webhooks. The destination address is checked when connecting, not
// just when it is saved, so DNS tricks cannot point it inside the network.
import https from 'https'
import dns from 'dns'
import { isIP, BlockList } from 'net'

const blocked = new BlockList()
for (const [net, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) blocked.addSubnet(net, prefix, 'ipv4')

// IPv6: only global unicast (2000::/3), minus the tunnelling ranges that can
// smuggle in a private IPv4 address.
const globalV6 = new BlockList()
globalV6.addSubnet('2000::', 3, 'ipv6')
for (const [net, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16]]) blocked.addSubnet(net, prefix, 'ipv6')

export function isPublicAddress(ip) {
  const version = isIP(ip)
  if (version === 4) return !blocked.check(ip, 'ipv4')
  if (version === 6) return globalV6.check(ip, 'ipv6') && !blocked.check(ip, 'ipv6')
  return false
}

export function isSafeWebhookUrl(url) {
  let u
  try { u = new URL(url) } catch { return false }
  if (u.protocol !== 'https:' || u.username || u.password) return false
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (isIP(host)) return isPublicAddress(host)
  if (!host.includes('.')) return false
  return !/(^|\.)(localhost|local|internal|lan|home|intranet|localdomain)$/.test(host)
}

export function safeLookup(hostname, options, cb) {
  dns.lookup(hostname, { ...options, all: true }, (err, addrs) => {
    if (err) return cb(err)
    if (!addrs.length || addrs.some(a => !isPublicAddress(a.address))) return cb(new Error('address not allowed'))
    return options.all ? cb(null, addrs) : cb(null, addrs[0].address, addrs[0].family)
  })
}

const agent = new https.Agent({ keepAlive: false, maxSockets: 10 })

function post(url, body) {
  if (!isSafeWebhookUrl(url)) return // IP literals never reach safeLookup
  const req = https.request(url, {
    method: 'POST',
    agent,
    lookup: safeLookup,
    timeout: 5000,
    headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
  }, res => res.resume()) // redirects are never followed
  req.on('timeout', () => req.destroy(new Error('timed out')))
  req.on('error', e => console.warn('Webhook failed:', new URL(url).host, e.message))
  req.end(body)
}

// Patient names and tracking codes never leave the clinic through a webhook.
export function redact(value) {
  if (Array.isArray(value)) return value.map(redact)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value).filter(([k]) => k !== 'notes' && k !== 'trackCode').map(([k, v]) => [k, redact(v)]),
  )
}

export function fireWebhooks(state, event, data) {
  if (!data) return
  const targets = state.webhooks.filter(w => w.events.includes(event) || w.events.includes('*'))
  if (!targets.length) return
  const body = JSON.stringify({ event, data: redact(data), timestamp: Date.now(), branch: state.activeBranch })
  for (const w of targets) post(w.url, body)
}
