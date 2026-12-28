import { fileURLToPath } from 'node:url'
import { buildApp, linkUrl } from './app.ts'
import { createLink, hasOwner } from './auth.ts'
import { openDataDb, openMail, port, publicUrl } from './config.ts'

const db = openDataDb()
const mail = openMail()
const canSend = typeof mail !== 'string'
const app = await buildApp({ db, publicUrl, webRoot: fileURLToPath(new URL('../dist', import.meta.url)), sendMail: canSend ? mail.send : undefined, logger: true })

if (!hasOwner(db)) {
  console.log(`\nNobody has an account yet. Open this link to create the owner's account:\n${linkUrl(publicUrl, createLink(db, 'owner', 'Owner'))}\n`)
}
await app.listen({ port, host: '0.0.0.0' })
if (canSend) mail.check().then(() => app.log.info('The mail server accepts the sign-in'), (error: unknown) => app.log.error(error, 'The mail server does not work'))
else app.log.warn(`Only the owner can have an account, because ${mail}`)

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await app.close()
    db.close()
    process.exit(0)
  })
}
