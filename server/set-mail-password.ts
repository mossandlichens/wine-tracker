// Asks for the password of the mail account, checks it with the mail server, and stores it encrypted.
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { mailSettings, passwordFiles } from './config.ts'
import { savePassword } from './mail-password.ts'
import { mailer } from './mail.ts'

if (!mailSettings?.user) {
  console.error('Set SMTP_HOST and SMTP_USER first.')
  process.exit(1)
}
const { user, host } = mailSettings
console.log(`Password for ${user} (it stays hidden while you type, then press Enter):`)
const nowhere = new Writable({ write: (_chunk, _encoding, done) => done() })
const input = createInterface({ input: process.stdin, output: nowhere, terminal: process.stdin.isTTY })
input.on('SIGINT', () => process.exit(130))
const password = await input.question('')
input.close()

console.log(`Signing in to ${host} and sending a test email to ${user}...`)
try {
  await mailer({ ...mailSettings, password }).send(user, { subject: 'Wine Tracker can send emails', text: 'This is a test. The mail account of Wine Tracker is set up.\n' })
} catch (error) {
  console.error(`That did not work, so nothing was saved. The mail server said:\n${(error as Error).message}`)
  process.exit(1)
}
savePassword(passwordFiles, password)
console.log('It worked. The password is saved, encrypted. Restart the app to use it.')
