// Licenses are Ed25519 signatures: the server only holds the PUBLIC key, so
// reading this source code does not let anyone create a valid license.
// With no LICENSE_PUBLIC_KEY configured, licensing is switched off.
import { generateKeyPairSync, createPublicKey, createPrivateKey, sign, verify } from 'crypto'

export function createKeyPair() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  return {
    publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    privateKey: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'),
  }
}

export function signLicense(privateKeyB64, customer, expires = null) {
  const body = Buffer.from(JSON.stringify({ customer, expires })).toString('base64url')
  const key = createPrivateKey({ key: Buffer.from(privateKeyB64, 'base64'), type: 'pkcs8', format: 'der' })
  return `QS2.${body}.${sign(null, Buffer.from(body), key).toString('base64url')}`
}

export function validateLicense(license, publicKeyB64) {
  if (!publicKeyB64) return true
  if (typeof license !== 'string' || license.length > 2000) return false
  const [tag, body, sig] = license.trim().split('.')
  if (tag !== 'QS2' || !body || !sig) return false
  try {
    const key = createPublicKey({ key: Buffer.from(publicKeyB64, 'base64'), type: 'spki', format: 'der' })
    if (!verify(null, Buffer.from(body), key, Buffer.from(sig, 'base64url'))) return false
    const { expires } = JSON.parse(Buffer.from(body, 'base64url').toString())
    return !expires || new Date(expires).getTime() > Date.now()
  } catch {
    return false
  }
}
