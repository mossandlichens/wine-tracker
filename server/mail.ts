import nodemailer from 'nodemailer'

export interface Message { subject: string; text: string }
export type SendMail = (to: string, message: Message) => Promise<void>

export interface MailSettings { host: string; port: number; user?: string; password?: string; from: string }

export function mailer({ host, port, user, password, from }: MailSettings): { send: SendMail; check: () => Promise<unknown> } {
  const transport = nodemailer.createTransport({
    host, port,
    secure: port === 465,
    requireTLS: !!user, // Never send a password over a connection that is not encrypted.
    auth: user ? { user, pass: password } : undefined,
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000,
  })
  return {
    send: async (to, message) => { await transport.sendMail({ from, to: { name: '', address: to }, ...message }) },
    check: () => transport.verify(),
  }
}

export const confirmation = (url: string): Message => ({
  subject: 'Create your Wine Tracker account',
  text: `Hello,\n\nOpen this link to confirm your email address and create your Wine Tracker account:\n\n${url}\n\nThe link works once, within 7 days. If you did not ask for this, you can ignore this email.\n`,
})
export const passwordReset = (appUrl: string, url: string): Message => ({
  subject: 'Your Wine Tracker account',
  text: `Hello,\n\nYou have a Wine Tracker account with this email address. Sign in here:\n\n${appUrl}\n\nIf you have forgotten your password, choose a new one with this link:\n\n${url}\n\nThe link works once, within 7 days. If you did not ask for this, you can ignore this email.\n`,
})
