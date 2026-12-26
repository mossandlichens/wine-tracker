import fastifyStatic from '@fastify/static'
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify'
import { parseNoteData } from '../shared/note.ts'
import * as auth from './auth.ts'
import type { Db } from './db.ts'
import * as mail from './mail.ts'
import * as notes from './notes.ts'

export interface AppOptions {
  db: Db
  /** The address people open, such as https://apps.mossandlichens.com/wine-tracker/ */
  publicUrl: URL
  /** The built web app. Left out in tests that only use the API. */
  webRoot?: string
  /** Sends an email. Without it, the owner passes invitation links on, and people cannot ask for one. */
  sendMail?: mail.SendMail
  logger?: boolean
}

const COOKIE = 'wine_tracker_session'
const text = (max: number, min = 1) => ({ type: 'string', minLength: min, maxLength: max })
const body = (properties: Record<string, object>) => ({
  schema: { body: { type: 'object', required: Object.keys(properties), properties } },
})
const EMAIL = { ...text(200), pattern: '^\\s*[^\\s@,;:<>()"]+@[^\\s@,;:<>()"]+\\s*$' }
const PASSWORD = text(200, 10)

export function inviteUrl(publicUrl: URL, token: string): string {
  // After the #, so the token never reaches a server log.
  return new URL(`#/link/${token}`, publicUrl).href
}

export async function buildApp({ db, publicUrl, webRoot, sendMail, logger = false }: AppOptions): Promise<FastifyInstance> {
  const base = publicUrl.pathname // always ends in /
  const app = Fastify({
    logger,
    bodyLimit: 256 * 1024,
    // Believe the client address reported by the proxy directly in front, and no one further away.
    trustProxy: (_address, hop) => hop === 0,
    // Works whether or not the proxy in front removes the /wine-tracker part.
    rewriteUrl(req) {
      const url = req.url ?? '/'
      if (base !== '/' && url === base.slice(0, -1)) return '/add-slash'
      return base !== '/' && url.startsWith(base) ? url.slice(base.length - 1) : url
    },
  })
  const cookie = (value: string, maxAge: number) =>
    `${COOKIE}=${value}; Path=${base}; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${publicUrl.protocol === 'https:' ? '; Secure' : ''}`
  const tokenOf = (req: FastifyRequest) =>
    req.headers.cookie?.split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1)
  const userOf = (req: FastifyRequest) => auth.sessionUser(db, tokenOf(req))
  const signIn = (reply: FastifyReply, user: auth.User) => {
    reply.header('set-cookie', cookie(auth.startSession(db, user.id), auth.SESSION_DAYS * 24 * 60 * 60))
    return user
  }
  const fail = (reply: FastifyReply, status: number, error: string) => reply.code(status).send({ error })

  app.setErrorHandler((error: Error & { statusCode?: number; validation?: unknown }, req, reply) => {
    if (error instanceof auth.AuthError) return fail(reply, 400, error.message)
    const status = error.statusCode ?? 500
    if (status >= 500) {
      req.log.error(error)
      return fail(reply, 500, 'Something went wrong on the server.')
    }
    return fail(reply, status, error.validation ? 'Some of the details are missing or not valid.' : error.message)
  })

  app.addHook('onRequest', async (req, reply) => {
    reply.headers({
      'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'x-robots-tag': 'noindex, nofollow',
    })
    if (publicUrl.protocol === 'https:') reply.header('strict-transport-security', 'max-age=31536000')
    const path = req.url.split('?')[0]!
    if (path.startsWith('/api/')) reply.header('cache-control', 'no-store')
    // Another site cannot send this header, so it cannot make changes in a member's name.
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers['x-wine-tracker'] !== '1') {
      return fail(reply, 403, 'This request did not come from Wine Tracker.')
    }
  })

  app.get('/add-slash', (_req, reply) => reply.redirect(base))
  app.get('/api/health', () => {
    db.prepare('SELECT 1').get()
    return { ok: true }
  })

  // --- Open to people who are not signed in ---
  const perAccount = new auth.Throttle(10, 15 * 60_000)
  const perAddress = new auth.Throttle(50, 15 * 60_000)

  app.get('/api/me', (req) => ({ user: userOf(req), emailSignUp: !!sendMail }))

  app.post<{ Body: { email: string; password: string } }>('/api/sign-in', body({ email: text(200), password: text(200) }), async (req, reply) => {
    const account = `${req.ip} ${auth.cleanEmail(req.body.email)}`
    if (perAccount.blocked(account) || perAddress.blocked(req.ip)) return fail(reply, 429, 'Too many attempts. Try again in 15 minutes.')
    const user = await auth.checkSignIn(db, req.body.email, req.body.password)
    if (!user) {
      perAccount.fail(account)
      perAddress.fail(req.ip)
      return fail(reply, 401, 'The email address or password is not right.')
    }
    perAccount.clear(account)
    return { user: signIn(reply, user) }
  })

  app.post<{ Body: { token: string } }>('/api/link', body({ token: text(100) }), (req, reply) => {
    if (perAddress.blocked(req.ip)) return fail(reply, 429, 'Too many attempts. Try again in 15 minutes.')
    const link = auth.findLink(db, req.body.token)
    if (!link) {
      perAddress.fail(req.ip)
      return fail(reply, 404, 'This link has been used or has expired. Ask for a new one.')
    }
    return reply.send({ kind: link.kind, label: link.label, email: link.email })
  })

  // Each request counts, also a good one, so nobody can fill a mailbox from here.
  const mailsTo = new auth.Throttle(3, 60 * 60_000)
  const mailsFrom = new auth.Throttle(20, 60 * 60_000)
  app.post<{ Body: { email: string } }>('/api/sign-up', body({ email: EMAIL }), (req, reply) => {
    if (!sendMail) return fail(reply, 404, 'This app cannot send emails. Ask the owner for an invitation link.')
    const email = auth.cleanEmail(req.body.email)
    if (mailsTo.blocked(email) || mailsFrom.blocked(req.ip)) return fail(reply, 429, 'Too many attempts. Try again in an hour.')
    mailsTo.fail(email)
    mailsFrom.fail(req.ip)
    const name = auth.invitedName(db, email)
    const message = name !== null ? mail.confirmation(inviteUrl(publicUrl, auth.inviteEmail(db, email, name)))
      : auth.accountStatus(db, email) === 'active' ? mail.alreadyMember(publicUrl.href) : null
    // The answer is the same and does not wait for the email, so it does not reveal who is invited.
    if (message) sendMail(email, message).catch((error: unknown) => req.log.error(error, 'The sign-up email could not be sent'))
    return reply.send({ ok: true })
  })

  app.post<{ Body: { token: string; name: string; email: string; password: string } }>(
    '/api/link/use', body({ token: text(100), name: { ...text(100), pattern: '\\S' }, email: EMAIL, password: PASSWORD }),
    async (req, reply) => {
      if (!auth.findLink(db, req.body.token)) return fail(reply, 404, 'This link has been used or has expired. Ask for a new one.')
      return { user: signIn(reply, await auth.redeemLink(db, req.body.token, req.body)) }
    },
  )

  app.post('/api/sign-out', (req, reply) => {
    const token = tokenOf(req)
    if (token) auth.endSession(db, token)
    return reply.header('set-cookie', cookie('', 0)).send({ ok: true })
  })

  // --- Members only: everything registered in here needs a sign-in ---
  await app.register(async (members) => {
    const current = new WeakMap<FastifyRequest, auth.User>()
    const me = (req: FastifyRequest) => current.get(req)!
    members.addHook('onRequest', async (req, reply) => {
      const user = userOf(req)
      if (!user) return fail(reply, 401, 'Sign in to continue.')
      current.set(req, user)
    })

    members.get('/api/notes', (req) => ({ notes: notes.listNotes(db, me(req).id) }))

    members.put<{ Params: { id: string }; Body: { rev: number; client: string; createdAt: string; values: unknown; grapes: unknown } }>(
      '/api/notes/:id',
      body({ rev: { type: 'integer', minimum: 0 }, client: text(50), createdAt: text(30), values: { type: 'object' }, grapes: { type: 'array' } }),
      (req, reply) => {
        const { rev, client, createdAt } = req.body
        if (!notes.isId(req.params.id) || !notes.isTime(createdAt)) return fail(reply, 400, 'This note is damaged.')
        let data
        try {
          data = parseNoteData(req.body)
        } catch (e) {
          return fail(reply, 400, (e as Error).message)
        }
        const result = notes.saveNote(db, me(req).id, req.params.id, { rev, client, createdAt, data })
        if (!result.ok) return fail(reply, 409, 'This note was changed on another device.')
        return reply.send({ note: result.note })
      },
    )

    members.delete<{ Params: { id: string } }>('/api/notes/:id', (req) => {
      notes.deleteNote(db, me(req).id, req.params.id)
      return { ok: true }
    })

    members.get('/api/backup', (req, reply) => reply
      .header('content-disposition', `attachment; filename="wine-tracker-${new Date().toISOString().slice(0, 10)}.json"`)
      .send(notes.exportNotes(db, me(req).id)))

    members.post('/api/backup', { bodyLimit: 50 * 1024 * 1024 }, (req, reply) => {
      try {
        return reply.send(notes.importNotes(db, me(req).id, req.body))
      } catch (e) {
        return fail(reply, 400, (e as Error).message)
      }
    })

    // --- Owner only ---
    await members.register(async (owner) => {
      owner.addHook('onRequest', async (req, reply) => {
        if (!me(req).isOwner) return fail(reply, 403, 'Only the owner can manage members.')
      })
      owner.get('/api/members', () => ({ members: auth.listMembers(db), invitations: auth.listInvitations(db) }))
      owner.post<{ Body: { name: string; email: string } }>('/api/invitations', body({ name: { ...text(100), pattern: '\\S' }, email: EMAIL }), async (req) => {
        const url = inviteUrl(publicUrl, auth.inviteEmail(db, req.body.email, req.body.name.trim()))
        if (!sendMail) return { sent: false, url }
        try {
          await sendMail(auth.cleanEmail(req.body.email), mail.invitation(me(req).name, url))
          return { sent: true }
        } catch (error) {
          req.log.error(error, 'The invitation email could not be sent')
          return { sent: false, url }
        }
      })
      owner.delete<{ Params: { id: string } }>('/api/invitations/:id', (req) => {
        db.prepare("DELETE FROM links WHERE id = ? AND kind = 'invite'").run(req.params.id)
        return { ok: true }
      })
      owner.put<{ Params: { id: string }; Body: { allowed: boolean } }>('/api/members/:id/access', body({ allowed: { type: 'boolean' } }), (req, reply) => (
        auth.setAccess(db, req.params.id, req.body.allowed) ? reply.send({ ok: true }) : fail(reply, 404, 'This member cannot be changed.')
      ))
      owner.post<{ Params: { id: string } }>('/api/members/:id/reset-link', (req, reply) => {
        const member = auth.listMembers(db).find((m) => m.id === req.params.id && !m.disabled)
        if (!member) return fail(reply, 404, 'This member has no access.')
        return reply.send({ url: inviteUrl(publicUrl, auth.createLink(db, 'reset', member.name, member.id)) })
      })
    })

    // The app itself, with the WSET terms in it, is only sent to members.
    if (webRoot) {
      await members.register(fastifyStatic, { root: `${webRoot}/members`, prefix: '/members/', decorateReply: false, index: false, cacheControl: false,
        setHeaders: (res) => { res.header('cache-control', 'private, max-age=31536000, immutable') } })
    }
  })

  if (webRoot) {
    await app.register(fastifyStatic, {
      root: webRoot, prefix: '/', cacheControl: false,
      allowedPath: (path) => !decodeURIComponent(path).replaceAll('\\', '/').replace(/\/+/g, '/').startsWith('/members'),
      setHeaders: (res, path) => { res.header('cache-control', path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache') },
    })
  }
  return app
}
