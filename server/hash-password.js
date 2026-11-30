// Usage: npm run hash-password
// Reads the password from a prompt so it does not end up in shell history.
import { scryptSync, randomBytes } from 'crypto'
import { createInterface } from 'readline'

const rl = createInterface({ input: process.stdin, output: process.stderr })
rl.question('Password (at least 10 characters): ', pw => {
  rl.close()
  if (pw.length < 10) {
    console.error('Too short.')
    process.exit(1)
  }
  const salt = randomBytes(16)
  console.log(`scrypt$${salt.toString('hex')}$${scryptSync(pw, salt, 64).toString('hex')}`)
})
