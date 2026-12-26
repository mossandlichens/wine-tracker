import nodemailer from 'nodemailer'

export interface Message { subject: string; text: string }
export type SendMail = (to: string, message: Message) => Promise<void>

export function mailer(smtpUrl: string, from: string): { send: SendMail; check: () => Promise<unknown> } {
  const transport = nodemailer.createTransport({ url: smtpUrl, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000 })
  return {
    send: async (to, message) => { await transport.sendMail({ from, to: { name: '', address: to }, ...message }) },
    check: () => transport.verify(),
  }
}

export const invitation = (from: string, url: string): Message => ({
  subject: 'Your invitation to Wine Tracker',
  text: `Hello,\n\n${from} has invited you to Wine Tracker, an app for tasting notes. Open this link to create your account:\n\n${url}\n\nThe link works once, within 7 days. If you did not expect this, you can ignore this email.\n`,
})
export const confirmation = (url: string): Message => ({
  subject: 'Create your Wine Tracker account',
  text: `Hello,\n\nOpen this link to confirm your email address and create your Wine Tracker account:\n\n${url}\n\nThe link works once, within 7 days. If you did not ask for this, you can ignore this email.\n`,
})
export const alreadyMember = (url: string): Message => ({
  subject: 'You already have a Wine Tracker account',
  text: `Hello,\n\nSomeone, probably you, asked for a new Wine Tracker account with this email address. You already have one. Sign in here:\n\n${url}\n\nIf you have forgotten your password, ask the owner of the app for a reset link.\n`,
})
