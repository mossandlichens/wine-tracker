import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { openDb } from './db.ts'
import { mailer } from './mail.ts'

export const port = Number(process.env.PORT ?? 3000)
export const publicUrl = new URL(process.env.PUBLIC_URL ?? `http://localhost:${port}/`)
if (!publicUrl.pathname.endsWith('/')) publicUrl.pathname += '/'

const { SMTP_URL, MAIL_FROM } = process.env
if (SMTP_URL && !MAIL_FROM) throw new Error('SMTP_URL is set, so MAIL_FROM is needed too: the address that emails come from.')
/** Undefined when no mail server is set. */
export const mail = SMTP_URL ? mailer(SMTP_URL, MAIL_FROM!) : undefined

export function openDataDb() {
  const dir = process.env.DATA_DIR ?? 'data'
  mkdirSync(dir, { recursive: true })
  return openDb(join(dir, 'wine-tracker.db'))
}
