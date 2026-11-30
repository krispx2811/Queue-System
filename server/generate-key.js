// License tool. Run on your own machine; keep the private key off the server:
//   node server/generate-key.js keypair
//   LICENSE_PRIVATE_KEY=... node server/generate-key.js sign "Customer name" [2027-12-31]
import { createKeyPair, signLicense } from './license.js'

const [cmd, customer, expires] = process.argv.slice(2)
if (cmd === 'keypair') {
  const k = createKeyPair()
  console.log(`Set on the server:\nLICENSE_PUBLIC_KEY=${k.publicKey}\n`)
  console.log(`Keep secret, never commit or deploy:\nLICENSE_PRIVATE_KEY=${k.privateKey}`)
} else if (cmd === 'sign' && customer && process.env.LICENSE_PRIVATE_KEY) {
  console.log(signLicense(process.env.LICENSE_PRIVATE_KEY, customer, expires || null))
} else {
  console.error('Usage: generate-key.js keypair | LICENSE_PRIVATE_KEY=... generate-key.js sign <customer> [expiry]')
  process.exit(1)
}
