import { fileURLToPath } from 'node:url'
import { buildApp, inviteUrl } from './app.ts'
import { createLink, hasOwner } from './auth.ts'
import { openDataDb, port, publicUrl } from './config.ts'

const db = openDataDb()
const app = await buildApp({ db, publicUrl, webRoot: fileURLToPath(new URL('../dist', import.meta.url)), logger: true })

if (!hasOwner(db)) {
  console.log(`\nNobody has an account yet. Open this link to create the owner's account:\n${inviteUrl(publicUrl, createLink(db, 'owner', 'Owner'))}\n`)
}
await app.listen({ port, host: '0.0.0.0' })

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await app.close()
    db.close()
    process.exit(0)
  })
}
