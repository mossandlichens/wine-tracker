import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Note } from '../shared/note.ts'
import { ApiError } from '../web/src/api.ts'
import { NoteStore } from '../web/src/store.ts'

class MemoryStorage {
  #m = new Map<string, string>()
  get length() { return this.#m.size }
  key(i: number) { return [...this.#m.keys()][i] ?? null }
  getItem(k: string) { return this.#m.get(k) ?? null }
  setItem(k: string, v: string) { this.#m.set(k, v) }
  removeItem(k: string) { this.#m.delete(k) }
}
/** A server with one member, following the same rules as server/notes.ts. */
class FakeServer {
  notes = new Map<string, Note & { client: string }>()
  online = true
  loseAnswer = false
  onPut = () => {}
  call = async (method: string, path: string, body?: any): Promise<any> => {
    if (!this.online) throw new ApiError(0, 'offline')
    const id = path.split('/')[1]!
    if (method === 'GET') return { notes: structuredClone([...this.notes.values()]) }
    if (method === 'DELETE') return this.notes.delete(id)
    const old = this.notes.get(id)
    if (old ? old.rev !== body.rev && old.client !== body.client : body.rev > 0) throw new ApiError(409, 'changed')
    this.notes.set(id, { id, rev: (old?.rev ?? 0) + 1, createdAt: body.createdAt, values: body.values, grapes: body.grapes, client: body.client })
    this.onPut()
    if (this.loseAnswer) throw new ApiError(0, 'lost')
    return { note: structuredClone(this.notes.get(id)) }
  }
  names() { return [...this.notes.values()].map((n) => n.values.name).sort() }
}
const make = (server: FakeServer, storage = new MemoryStorage()) =>
  new NoteStore({ userId: 'u', call: server.call as never, storage, onSignedOut: () => {}, delay: 1e6, retry: 1e6 })
const blank = (): Note => ({ id: crypto.randomUUID(), rev: 0, createdAt: '2027-01-01T00:00:00Z', values: {}, grapes: [] })
const named = (name: string) => ({ values: { name }, grapes: [] })

test('a note written without a connection survives closing the app and is sent later', async (t) => {
  const server = new FakeServer(), storage = new MemoryStorage()
  const first = make(server, storage)
  t.after(() => first.stop())
  await first.load()
  server.online = false
  first.edit(blank(), named('Barolo'))
  await first.flush()
  assert.equal(first.snapshot.status, 'offline')
  server.online = true
  const second = make(server, storage)
  t.after(() => second.stop())
  await second.load()
  assert.deepEqual(server.names(), ['Barolo'])
  assert.equal(second.unsaved(), 0)
})

test('typing while a save is under way loses nothing', async (t) => {
  const server = new FakeServer(), store = make(server), note = blank()
  t.after(() => store.stop())
  store.edit(note, named('Bar'))
  server.onPut = () => { server.onPut = () => {}; store.edit(note, named('Barolo')) }
  await store.flush()
  assert.equal(store.unsaved(), 1)
  await store.flush()
  assert.deepEqual(server.names(), ['Barolo'])
  assert.equal(store.unsaved(), 0)
})

test('a save whose answer was lost does not create a copy', async (t) => {
  const server = new FakeServer(), store = make(server), note = blank()
  t.after(() => store.stop())
  server.loseAnswer = true
  store.edit(note, named('Bar'))
  await store.flush()
  server.loseAnswer = false
  store.edit(note, named('Barolo'))
  await store.flush()
  assert.deepEqual(server.names(), ['Barolo'])
})

test('changes on two devices are both kept', async (t) => {
  const server = new FakeServer(), phone = make(server), laptop = make(server), note = blank()
  t.after(() => { phone.stop(); laptop.stop() })
  phone.edit(note, named('Barolo'))
  await phone.flush()
  await laptop.load()
  laptop.edit(note, named('Barolo laptop'))
  await laptop.flush()
  phone.edit(note, named('Barolo phone'))
  await phone.flush()
  await phone.flush()
  assert.deepEqual(server.names(), ['Barolo laptop', 'Barolo phone (copy)'])
  assert.deepEqual(phone.snapshot.notes.map((n) => n.values.name).sort(), server.names())
})

test('a note without a name waits on the device, and deleting it works offline', async (t) => {
  const server = new FakeServer(), store = make(server), note = blank()
  t.after(() => store.stop())
  store.edit(note, { values: { acidity: 'High' }, grapes: [] })
  await store.flush()
  assert.equal(server.notes.size, 0)
  assert.equal(store.unsaved(), 1)
  server.online = false
  await store.remove(note.id)
  assert.equal(store.unsaved(), 0)
})

test('a failed delete keeps the note', async (t) => {
  const server = new FakeServer(), store = make(server), note = blank()
  t.after(() => store.stop())
  store.edit(note, named('Barolo'))
  await store.flush()
  server.online = false
  await assert.rejects(store.remove(note.id))
  assert.equal(store.snapshot.notes.length, 1)
})
