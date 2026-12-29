import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { openDb } from './db.ts'
import { readPassword } from './mail-password.ts'
import { mailer, type MailSettings } from './mail.ts'

export const port = Number(process.env.PORT ?? 3000)
export const publicUrl = new URL(process.env.PUBLIC_URL ?? `http://localhost:${port}/`)
if (!publicUrl.pathname.endsWith('/')) publicUrl.pathname += '/'

const dataDir = process.env.DATA_DIR ?? 'data'
const { SMTP_HOST, SMTP_PORT, SMTP_USER, MAIL_FROM, MAIL_KEY, MAIL_PASSWORD_FILE = 'mail-password.enc' } = process.env
export const mailSettings: MailSettings | undefined = SMTP_HOST
  ? { host: SMTP_HOST, port: Number(SMTP_PORT || 465), user: SMTP_USER || undefined, from: MAIL_FROM || `Wine Tracker <${SMTP_USER}>` }
  : undefined

/** The mail account to send from, or the reason why there is none. */
export function openMail(): ReturnType<typeof mailer> | string {
  if (!mailSettings) return 'SMTP_HOST is not set'
  if (!mailSettings.user) return mailer(mailSettings)
  if (!MAIL_KEY) return 'MAIL_KEY is not set'
  try {
    const password = readPassword(MAIL_PASSWORD_FILE, MAIL_KEY)
    return password === null ? `there is no password in ${MAIL_PASSWORD_FILE}` : mailer({ ...mailSettings, password })
  } catch (error) {
    return `${MAIL_PASSWORD_FILE} cannot be decrypted with MAIL_KEY (${(error as Error).message})`
  }
}

export function openDataDb() {
  mkdirSync(dataDir, { recursive: true })
  return openDb(join(dataDir, 'wine-tracker.db'))
}
