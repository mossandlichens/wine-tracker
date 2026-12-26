import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { transaction, type Db } from './db.ts'

const DAY = 24 * 60 * 60 * 1000
export const SESSION_DAYS = 60
export const LINK_DAYS = 7

export interface User {
  id: string
  email: string
  name: string
  isOwner: boolean
}
interface UserRow { id: string; email: string; name: string; password: string; is_owner: number; disabled: number }
export interface LinkRow { id: string; kind: 'owner' | 'sign-up' | 'reset'; label: string; user_id: string | null; expires_at: number }

const toUser = (r: UserRow): User => ({ id: r.id, email: r.email, name: r.name, isOwner: r.is_owner === 1 })
// Only hashes of tokens are stored, so a copy of the database cannot be used to sign in.
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')
const newToken = () => randomBytes(32).toString('base64url')
export const cleanEmail = (email: string) => email.trim().toLowerCase()

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize('NFKC'), salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, key) => (e ? reject(e) : resolve(key)))
  })
}
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  return `${salt.toString('base64')}:${(await derive(password, salt)).toString('base64')}`
}
async function passwordMatches(password: string, stored: string): Promise<boolean> {
  const [salt, key] = stored.split(':').map((p) => Buffer.from(p, 'base64'))
  return timingSafeEqual(await derive(password, salt!), key!)
}
const NOBODY = `${Buffer.alloc(16).toString('base64')}:${Buffer.alloc(32).toString('base64')}`

export async function checkSignIn(db: Db, email: string, password: string): Promise<User | null> {
  const row = db.prepare('SELECT * FROM users WHERE email = ? AND disabled = 0').get(cleanEmail(email)) as UserRow | undefined
  // An unknown address takes as long as a wrong password, so timing does not reveal members.
  const ok = await passwordMatches(password, row?.password ?? NOBODY)
  return ok && row ? toUser(row) : null
}

export function startSession(db: Db, userId: string): string {
  const token = newToken()
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now())
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(hashToken(token), userId, Date.now() + SESSION_DAYS * DAY)
  return token
}
export function endSession(db: Db, token: string): void {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token))
}
export function sessionUser(db: Db, token: string | undefined): User | null {
  if (!token) return null
  const row = db.prepare(`
    SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND u.disabled = 0
  `).get(hashToken(token), Date.now()) as UserRow | undefined
  return row ? toUser(row) : null
}

/** The label is the email address for a sign-up link, and the member's name for a reset link. */
export function createLink(db: Db, kind: LinkRow['kind'], label: string, userId: string | null = null): string {
  const token = newToken()
  transaction(db, () => {
    db.prepare('DELETE FROM links WHERE expires_at < ?').run(Date.now())
    // A new link replaces the earlier one of the same kind.
    if (kind === 'owner') db.prepare("DELETE FROM links WHERE kind = 'owner'").run()
    if (kind === 'sign-up') db.prepare("DELETE FROM links WHERE kind = 'sign-up' AND label = ?").run(label)
    if (kind === 'reset') db.prepare("DELETE FROM links WHERE kind = 'reset' AND user_id = ?").run(userId)
    db.prepare('INSERT INTO links (id, token_hash, kind, label, user_id, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(randomUUID(), hashToken(token), kind, label, userId, Date.now() + LINK_DAYS * DAY)
  })
  return token
}
export function memberByEmail(db: Db, address: string): (User & { disabled: boolean }) | null {
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail(address)) as UserRow | undefined
  return row ? { ...toUser(row), disabled: row.disabled === 1 } : null
}
export function findLink(db: Db, token: string): LinkRow | null {
  return (db.prepare('SELECT * FROM links WHERE token_hash = ? AND expires_at > ?').get(hashToken(token), Date.now()) as LinkRow | undefined) ?? null
}
export const hasOwner = (db: Db) => db.prepare('SELECT 1 FROM users WHERE is_owner = 1').get() !== undefined

export class AuthError extends Error {}

/** Uses up a link. Returns the member it belongs to. */
export async function redeemLink(db: Db, token: string, input: { name: string; email: string; password: string }): Promise<User> {
  const password = await hashPassword(input.password)
  return transaction(db, () => {
    const link = findLink(db, token)
    if (!link) throw new AuthError('This link has been used or has expired. Ask for a new one.')
    db.prepare('DELETE FROM links WHERE id = ?').run(link.id)
    let id = link.user_id
    if (link.kind === 'reset') {
      const changed = db.prepare('UPDATE users SET password = ? WHERE id = ? AND disabled = 0').run(password, id)
      if (changed.changes === 0) throw new AuthError('This account no longer has access.')
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id)
    } else {
      // Only the address that received the sign-up link is confirmed, so the account is for that one.
      const email = link.kind === 'sign-up' ? link.label : cleanEmail(input.email)
      if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw new AuthError('That email address already has an account.')
      id = randomUUID()
      db.prepare('INSERT INTO users (id, email, name, password, is_owner, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, email, input.name.trim(), password, link.kind === 'owner' ? 1 : 0, Date.now())
    }
    return toUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id) as unknown as UserRow)
  })
}

export function listMembers(db: Db) {
  const rows = db.prepare('SELECT * FROM users ORDER BY created_at').all() as unknown as UserRow[]
  return rows.map((r) => ({ ...toUser(r), disabled: r.disabled === 1 }))
}
export function setAccess(db: Db, userId: string, allowed: boolean): boolean {
  return transaction(db, () => {
    const done = db.prepare('UPDATE users SET disabled = ? WHERE id = ? AND is_owner = 0').run(allowed ? 0 : 1, userId).changes > 0
    if (done && !allowed) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId)
      db.prepare('DELETE FROM links WHERE user_id = ?').run(userId)
    }
    return done
  })
}

/** Slows down password guessing. Kept in memory, so a restart clears it. */
export class Throttle {
  #fails = new Map<string, { count: number; until: number }>()
  #limit: number
  #windowMs: number
  constructor(limit: number, windowMs: number) {
    this.#limit = limit
    this.#windowMs = windowMs
  }
  blocked(key: string): boolean {
    const f = this.#fails.get(key)
    return !!f && f.until > Date.now() && f.count >= this.#limit
  }
  fail(key: string): void {
    const now = Date.now()
    if (this.#fails.size > 10_000) for (const [k, v] of this.#fails) if (v.until <= now) this.#fails.delete(k)
    const f = this.#fails.get(key)
    if (f && f.until > now) f.count++
    else this.#fails.set(key, { count: 1, until: now + this.#windowMs })
  }
  clear(key: string): void {
    this.#fails.delete(key)
  }
}
