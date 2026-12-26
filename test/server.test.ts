import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../server/app.ts'
import { createLink } from '../server/auth.ts'
import { openDb } from '../server/db.ts'
import type { SendMail } from '../server/mail.ts'

const PASSWORD = 'correct horse battery'
const HOST = 'https://example.test/wine-tracker/'

async function setup(webRoot?: string, sendMail?: SendMail) {
  const db = openDb(':memory:')
  const app = await buildApp({ db, publicUrl: new URL(HOST), webRoot, sendMail })
  const owner = await join_(app, createLink(db, 'owner', 'Owner'), 'owner@example.com')
  return { db, app, owner }
}
type Call = (method: InjectOptions['method'], url: string, payload?: object) => Promise<{ status: number; body: any }>
function client(app: FastifyInstance, cookie = ''): Call {
  return async (method, url, payload) => {
    const r = await app.inject({ method, url, payload, headers: { cookie, 'x-wine-tracker': '1' } })
    return { status: r.statusCode, body: r.headers['content-type']?.includes('json') ? r.json() : r.body }
  }
}
async function join_(app: FastifyInstance, token: string, email: string): Promise<Call> {
  const r = await app.inject({ method: 'POST', url: '/api/link/use', headers: { 'x-wine-tracker': '1' }, payload: { token, email, name: 'Test', password: PASSWORD } })
  assert.equal(r.statusCode, 200, r.body)
  const header = String(r.headers['set-cookie'])
  assert.match(header, /Path=\/wine-tracker\/; .*HttpOnly; SameSite=Strict; Secure/)
  return client(app, header.split(';')[0])
}
async function invite(app: FastifyInstance, owner: Call, email: string) {
  const { body } = await owner('POST', '/api/invitations', { name: 'Test', email })
  const token = body.url.split('#/link/')[1]
  return { token, call: await join_(app, token, email) }
}
const note = (name: string, rev = 0, clientId = 'phone') => ({ rev, client: clientId, createdAt: '2027-01-02T10:00:00.000Z', values: { name }, grapes: [] })

test('every members-only address refuses people who are not signed in', async () => {
  const { app } = await setup()
  const stranger = client(app)
  const id = randomUUID()
  const calls: [InjectOptions['method'], string, object?][] = [
    ['GET', '/api/notes'], ['PUT', `/api/notes/${id}`, note('x')], ['DELETE', `/api/notes/${id}`],
    ['GET', '/api/backup'], ['POST', '/api/backup', {}],
    ['GET', '/api/members'], ['POST', '/api/invitations', { name: 'x', email: 'x@example.com' }], ['DELETE', `/api/invitations/${id}`],
    ['PUT', `/api/members/${id}/access`, { allowed: true }], ['POST', `/api/members/${id}/reset-link`],
  ]
  for (const [method, url, payload] of calls) assert.equal((await stranger(method, url, payload)).status, 401, `${method} ${url}`)
  assert.deepEqual((await stranger('GET', '/api/me')).body, { user: null, emailSignUp: false })
})

test('the app files are only sent to members, however the path is written', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wt-'))
  mkdirSync(join(root, 'members'))
  writeFileSync(join(root, 'index.html'), 'public page')
  writeFileSync(join(root, 'members', 'App.js'), 'secret')
  const { app, owner } = await setup(root)
  const stranger = client(app)
  assert.equal((await stranger('GET', '/')).body, 'public page')
  for (const path of ['/members/App.js', '/wine-tracker/members/App.js', '//members/App.js', '/./members/App.js', '/x/../members/App.js', '/%6dembers/App.js', '/members%2fApp.js', '/%2e/members/App.js', '/members%5cApp.js', '/%2fmembers/App.js']) {
    const r = await stranger('GET', path)
    assert.notEqual(r.status, 200, path)
    assert.doesNotMatch(JSON.stringify(r.body), /secret/, path)
  }
  assert.equal((await owner('GET', '/members/App.js')).body, 'secret')
})

test('an invitation works once, and only the owner can invite', async () => {
  const { app, owner } = await setup()
  const { token, call: member } = await invite(app, owner, 'a@example.com')
  const again = await client(app)('POST', '/api/link/use', { token, email: 'b@example.com', name: 'B', password: PASSWORD })
  assert.equal(again.status, 404)
  assert.equal((await member('POST', '/api/invitations', { name: 'x', email: 'x@example.com' })).status, 403)
  assert.equal((await member('GET', '/api/members')).status, 403)
})

test('a revoked or expired invitation no longer works', async () => {
  const { app, db, owner } = await setup()
  const use = (url: string) => client(app)('POST', '/api/link', { token: url.split('#/link/')[1] })
  const first = (await owner('POST', '/api/invitations', { name: 'x', email: 'x@example.com' })).body.url
  assert.equal((await use(first)).status, 200)
  const { invitations } = (await owner('GET', '/api/members')).body
  await owner('DELETE', `/api/invitations/${invitations[0].id}`)
  assert.equal((await use(first)).status, 404)
  const second = (await owner('POST', '/api/invitations', { name: 'y', email: 'y@example.com' })).body.url
  db.prepare('UPDATE links SET expires_at = 1').run()
  assert.equal((await use(second)).status, 404)
})

test('a removed member is signed out at once, and gets their notes back with their access', async () => {
  const { app, owner } = await setup()
  const { call: member } = await invite(app, owner, 'a@example.com')
  await member('PUT', `/api/notes/${randomUUID()}`, note('Rioja'))
  const { members } = (await owner('GET', '/api/members')).body
  const id = members.find((m: any) => m.email === 'a@example.com').id
  assert.equal((await owner('PUT', `/api/members/${id}/access`, { allowed: false })).status, 200)
  assert.equal((await member('GET', '/api/notes')).status, 401)
  const signIn = () => client(app)('POST', '/api/sign-in', { email: 'A@example.com ', password: PASSWORD })
  assert.equal((await signIn()).status, 401)
  await owner('PUT', `/api/members/${id}/access`, { allowed: true })
  assert.equal((await signIn()).status, 200)
  const ownerId = members.find((m: any) => m.isOwner).id
  assert.equal((await owner('PUT', `/api/members/${ownerId}/access`, { allowed: false })).status, 404)
})

test('a reset link sets a new password and ends old sessions', async () => {
  const { app, owner } = await setup()
  const { call: member } = await invite(app, owner, 'a@example.com')
  const id = (await member('GET', '/api/me')).body.user.id
  const { url } = (await owner('POST', `/api/members/${id}/reset-link`)).body
  const r = await client(app)('POST', '/api/link/use', { token: url.split('#/link/')[1], name: 'x', email: 'x@example.com', password: 'another long one' })
  assert.equal(r.body.user.email, 'a@example.com')
  assert.equal((await member('GET', '/api/notes')).status, 401)
  assert.equal((await client(app)('POST', '/api/sign-in', { email: 'a@example.com', password: PASSWORD })).status, 401)
  assert.equal((await client(app)('POST', '/api/sign-in', { email: 'a@example.com', password: 'another long one' })).status, 200)
})

test('repeated wrong passwords are blocked', async () => {
  const { app } = await setup()
  const attempt = (password: string) => client(app)('POST', '/api/sign-in', { email: 'owner@example.com', password })
  for (let i = 0; i < 10; i++) assert.equal((await attempt('wrong')).status, 401)
  assert.equal((await attempt(PASSWORD)).status, 429)
})

test('members never see or change each other\'s notes', async () => {
  const { app, owner } = await setup()
  const { call: member } = await invite(app, owner, 'a@example.com')
  const id = randomUUID()
  await member('PUT', `/api/notes/${id}`, note('Private'))
  assert.deepEqual((await owner('GET', '/api/notes')).body.notes, [])
  assert.deepEqual((await owner('GET', '/api/backup')).body.notes, [])
  await owner('PUT', `/api/notes/${id}`, note('Mine'))
  await owner('DELETE', `/api/notes/${id}`)
  assert.equal((await member('GET', '/api/notes')).body.notes[0].values.name, 'Private')
})

test('a stale save from another device is refused, but a repeated save is not', async () => {
  const { owner } = await setup()
  const url = `/api/notes/${randomUUID()}`
  assert.equal((await owner('PUT', url, note('v1'))).body.note.rev, 1)
  assert.equal((await owner('PUT', url, note('v2'))).body.note.rev, 2, 'same device, answer to v1 was lost')
  assert.equal((await owner('PUT', url, note('v3', 1, 'laptop'))).status, 409)
  assert.equal((await owner('PUT', url, note('v3', 2, 'laptop'))).body.note.rev, 3)
  await owner('DELETE', url)
  assert.equal((await owner('PUT', url, note('v4', 3))).status, 409, 'deleted elsewhere')
})

test('bad notes are refused', async () => {
  const { owner } = await setup()
  const put = (values: object, grapes: unknown[] = []) => owner('PUT', `/api/notes/${randomUUID()}`, { ...note('x'), values, grapes })
  for (const values of [{}, { name: '  ' }, { name: 'x', acidity: 'Huge' }, { name: 'x', nope: 'y' }, { name: 'x', tasted: '2027-02-31' }, { name: 'x', noseComments: 'a'.repeat(5001) }, { name: 5 }]) {
    assert.equal((await put(values)).status, 400, JSON.stringify(values).slice(0, 60))
  }
  assert.equal((await put({ name: 'x' }, [''])).status, 400)
  assert.equal((await owner('PUT', '/api/notes/not-an-id', note('x'))).status, 400)
})

test('a backup restores deleted notes without loss and leaves others alone', async () => {
  const { owner } = await setup()
  const [a, b] = [randomUUID(), randomUUID()]
  await owner('PUT', `/api/notes/${a}`, { ...note('Chablis'), values: { name: 'Chablis', noseComments: 'Ça sent\nbon' }, grapes: ['Chardonnay'] })
  await owner('PUT', `/api/notes/${b}`, note('Rioja'))
  const { body: backup } = await owner('GET', '/api/backup')
  await owner('DELETE', `/api/notes/${a}`)
  await owner('PUT', `/api/notes/${b}`, note('Rioja Reserva', 1))
  assert.deepEqual((await owner('POST', '/api/backup', backup)).body, { added: 1, skipped: 1 })
  const after = (await owner('GET', '/api/backup')).body.notes
  assert.deepEqual(after.find((n: any) => n.id === a), backup.notes.find((n: any) => n.id === a))
  assert.equal(after.find((n: any) => n.id === b).values.name, 'Rioja Reserva')
  assert.equal((await owner('POST', '/api/backup', { hello: 1 })).status, 400)
})

test('changes need the app\'s own header, and the address works with and without the prefix', async () => {
  const { app } = await setup()
  assert.equal((await app.inject({ method: 'POST', url: '/api/sign-out' })).statusCode, 403)
  assert.equal((await app.inject('/wine-tracker/api/health')).statusCode, 200)
  assert.equal((await app.inject('/api/health')).statusCode, 200)
  assert.equal((await app.inject('/wine-tracker')).headers.location, '/wine-tracker/')
})

function mailbox() {
  const sent: { to: string; subject: string; token?: string }[] = []
  const send: SendMail = async (to, { subject, text }) => { sent.push({ to, subject, token: /#\/link\/([\w-]+)/.exec(text)?.[1] }) }
  return { sent, send }
}

test('an invited person creates an account by email, for the invited address only', async () => {
  const { sent, send } = mailbox()
  const { app, owner } = await setup(undefined, send)
  assert.deepEqual((await owner('POST', '/api/invitations', { name: 'Asha', email: ' Asha@Example.com' })).body, { sent: true })
  const stranger = client(app)
  assert.deepEqual((await stranger('POST', '/api/sign-up', { email: 'asha@example.com' })).body, { ok: true })
  assert.deepEqual(sent.map((m) => m.to), ['asha@example.com', 'asha@example.com'])
  assert.equal((await stranger('POST', '/api/link', { token: sent[0]!.token })).status, 404, 'the newer link replaced it')
  assert.deepEqual((await stranger('POST', '/api/link', { token: sent[1]!.token })).body, { kind: 'invite', label: 'Asha', email: 'asha@example.com' })
  const member = await join_(app, sent[1]!.token!, 'someone-else@example.com')
  assert.equal((await member('GET', '/api/me')).body.user.email, 'asha@example.com')
  assert.deepEqual((await owner('GET', '/api/members')).body.invitations, [])
  assert.equal((await owner('POST', '/api/invitations', { name: 'Asha', email: 'asha@example.com' })).status, 400)
})

test('asking for an account does not reveal who is invited or a member', async () => {
  const { sent, send } = mailbox()
  const { app } = await setup(undefined, send)
  const ask = (email: string) => client(app)('POST', '/api/sign-up', { email })
  assert.deepEqual((await ask('stranger@example.com')).body, { ok: true })
  assert.equal(sent.length, 0)
  assert.deepEqual((await ask('owner@example.com')).body, { ok: true })
  assert.equal(sent.length, 1)
  assert.equal(sent[0]!.token, undefined)
  assert.equal((await ask('a@example.com,b@example.com')).status, 400)
})

test('an expired email invitation can be renewed, a withdrawn one cannot', async () => {
  const { sent, send } = mailbox()
  const { app, db, owner } = await setup(undefined, send)
  const ask = () => client(app)('POST', '/api/sign-up', { email: 'a@example.com' })
  await owner('POST', '/api/invitations', { name: 'A', email: 'a@example.com' })
  db.prepare('UPDATE links SET expires_at = 1').run()
  assert.equal((await client(app)('POST', '/api/link', { token: sent[0]!.token })).status, 404)
  await ask()
  assert.equal((await client(app)('POST', '/api/link', { token: sent[1]!.token })).status, 200)
  const { invitations } = (await owner('GET', '/api/members')).body
  assert.equal(invitations.length, 1)
  await owner('DELETE', `/api/invitations/${invitations[0].id}`)
  await ask()
  assert.equal(sent.length, 2)
})

test('one address can only be sent a few emails an hour', async () => {
  const { sent, send } = mailbox()
  const { app, owner } = await setup(undefined, send)
  await owner('POST', '/api/invitations', { name: 'A', email: 'a@example.com' })
  const statuses = []
  for (let i = 0; i < 4; i++) statuses.push((await client(app)('POST', '/api/sign-up', { email: 'A@example.com' })).status)
  assert.deepEqual(statuses, [200, 200, 200, 429])
  assert.equal(sent.length, 4)
})

test('without a working mail server the owner gets the link instead', async () => {
  const none = await setup()
  assert.equal((await client(none.app)('GET', '/api/me')).body.emailSignUp, false)
  assert.equal((await client(none.app)('POST', '/api/sign-up', { email: 'a@example.com' })).status, 404)
  const broken = await setup(undefined, async () => { throw new Error('refused') })
  const { body } = await broken.owner('POST', '/api/invitations', { name: 'A', email: 'a@example.com' })
  assert.equal(body.sent, false)
  await join_(broken.app, body.url.split('#/link/')[1], 'a@example.com')
})

test('a database from the first version is upgraded, and its open invitation still works', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'wt-')), 'old.db')
  const old = openDb(file)
  old.exec('DROP INDEX links_invited_email; ALTER TABLE links DROP COLUMN email; PRAGMA user_version = 1')
  const token = 'an-old-token'
  old.prepare("INSERT INTO links (id, token_hash, kind, label, expires_at) VALUES ('1', ?, 'invite', 'Asha', ?)").run(createHash('sha256').update(token).digest('hex'), Date.now() + 60_000)
  old.close()
  const app = await buildApp({ db: openDb(file), publicUrl: new URL(HOST) })
  const member = await join_(app, token, 'asha@example.com')
  assert.equal((await member('GET', '/api/me')).body.user.email, 'asha@example.com')
})
