import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { openDb } from './db.ts'
import { readPassword } from './mail-password.ts'
import { mailer, type MailSettings } from './mail.ts'

export const port = Number(process.env.PORT ?? 3000)
export const publicUrl = new URL(process.env.PUBLIC_URL ?? `http://localhost:${port}/`)
if (!publicUrl.pathname.endsWith('/')) publicUrl.pathname += '/'

const dataDir = process.env.DATA_DIR ?? 'data'
const { SMTP_HOST, SMTP_PORT, SMTP_USER, MAIL_FROM, MAIL_PASSWORD_FILE = 'mail/mail-password.enc', MAIL_KEY_FILE = 'key/mail.key' } = process.env
export const mailSettings: MailSettings | undefined = SMTP_HOST
  ? { host: SMTP_HOST, port: Number(SMTP_PORT || 465), user: SMTP_USER || undefined, from: MAIL_FROM || `Wine Tracker <${SMTP_USER}>` }
  : undefined

/** The mail account to send from, or the reason why there is none. */
export function openMail(): ReturnType<typeof mailer> | string {
  if (!mailSettings) return 'SMTP_HOST is not set'
  if (!mailSettings.user) return mailer(mailSettings)
  try {
    const password = readPassword({ encrypted: MAIL_PASSWORD_FILE, key: MAIL_KEY_FILE })
    return password === null ? `there is no file ${MAIL_PASSWORD_FILE}` : mailer({ ...mailSettings, password })
  } catch (error) {
    return `${MAIL_PASSWORD_FILE} cannot be decrypted with ${MAIL_KEY_FILE} (${(error as Error).message})`
  }
}

export function openDataDb() {
  mkdirSync(dataDir, { recursive: true })
  return openDb(join(dataDir, 'wine-tracker.db'))
}
