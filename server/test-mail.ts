// Sends a test email from the app's mail account to that same account.
import { mailSettings, openMail } from './config.ts'

const mail = openMail()
if (typeof mail === 'string' || !mailSettings?.user) {
  console.error(`No email was sent, because ${typeof mail === 'string' ? mail : 'SMTP_USER is not set'}.`)
  process.exit(1)
}
try {
  await mail.send(mailSettings.user, { subject: 'Wine Tracker can send emails', text: 'This is a test. The mail account of Wine Tracker is set up.\n' })
  console.log(`It worked. A test email is on its way to ${mailSettings.user}.`)
} catch (error) {
  console.error(`No email was sent. ${mailSettings.host} said:\n${(error as Error).message}`)
  process.exit(1)
}
