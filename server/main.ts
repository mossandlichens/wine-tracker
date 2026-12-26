import { fileURLToPath } from 'node:url'
import { buildApp, inviteUrl } from './app.ts'
import { createLink, hasOwner } from './auth.ts'
import { mail, openDataDb, port, publicUrl } from './config.ts'

const db = openDataDb()
const app = await buildApp({ db, publicUrl, webRoot: fileURLToPath(new URL('../dist', import.meta.url)), sendMail: mail?.send, logger: true })

if (!hasOwner(db)) {
  console.log(`\nNobody has an account yet. Open this link to create the owner's account:\n${inviteUrl(publicUrl, createLink(db, 'owner', 'Owner'))}\n`)
}
await app.listen({ port, host: '0.0.0.0' })
if (mail) mail.check().then(() => app.log.info('The mail server accepts the sign-in'), (error: unknown) => app.log.error(error, 'The mail server does not work. Check SMTP_URL'))
else app.log.warn('SMTP_URL is not set, so invitation links are shown to the owner instead of emailed')

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await app.close()
    db.close()
    process.exit(0)
  })
}
