import { fromEarlierVersion, type Note, type NoteData } from '../../shared/note.ts'
import { ApiError } from './api.ts'

type Call = <T>(method: string, path: string, body?: unknown) => Promise<T>
type Storage_ = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>
export type Status = 'saved' | 'saving' | 'offline' | 'refused'

interface Options {
  userId: string
  call: Call
  storage: Storage_
  onSignedOut: () => void
  delay?: number
  retry?: number
}

/**
 * Holds the member's notes. Every change is first kept on this device, then sent to the
 * server, and only forgotten here once the server has it.
 */
export class NoteStore {
  #notes = new Map<string, Note>()
  #pending = new Set<string>()
  #o: Required<Options>
  #client: string
  #listeners = new Set<() => void>()
  #timer: ReturnType<typeof setTimeout> | undefined
  #running: Promise<void> | null = null
  snapshot: { notes: Note[]; pending: ReadonlySet<string>; status: Status; error: string } = { notes: [], pending: new Set(), status: 'saved', error: '' }

  constructor(options: Options) {
    this.#o = { delay: 700, retry: 10_000, ...options }
    this.#client = this.#o.storage.getItem('wt:client') ?? crypto.randomUUID()
    this.#o.storage.setItem('wt:client', this.#client)
  }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => { this.#listeners.delete(listener) }
  }
  #emit(status: Status = this.snapshot.status, error = '') {
    this.snapshot = { notes: [...this.#notes.values()], pending: new Set(this.#pending), status, error }
    for (const l of this.#listeners) l()
  }

  #key(id: string) { return `wt:${this.#o.userId}:${id}` }
  #keep(note: Note) {
    this.#notes.set(note.id, note)
    this.#pending.add(note.id)
    this.#o.storage.setItem(this.#key(note.id), JSON.stringify(note))
  }
  #forget(id: string) {
    this.#pending.delete(id)
    this.#o.storage.removeItem(this.#key(id))
  }

  async load(): Promise<void> {
    const { notes } = await this.#o.call<{ notes: Note[] }>('GET', 'notes')
    this.#notes = new Map(notes.map((n) => [n.id, n]))
    const prefix = this.#key('')
    const keys = Array.from({ length: this.#o.storage.length }, (_, i) => this.#o.storage.key(i)!).filter((k) => k.startsWith(prefix))
    for (const key of keys) {
      const note = fromEarlierVersion(JSON.parse(this.#o.storage.getItem(key)!) as Note)
      this.#notes.set(note.id, note)
      this.#pending.add(note.id)
    }
    this.#emit()
    await this.flush()
  }

  edit(note: Note, change: NoteData): void {
    const latest = this.#notes.get(note.id) ?? note
    this.#keep({ ...latest, ...change })
    this.#emit('saving')
    this.#schedule(this.#o.delay)
  }

  async remove(id: string): Promise<void> {
    // Let a save that is under way finish first, or it would bring the note back.
    this.#running && await this.#running
    const note = this.#notes.get(id)
    try {
      await this.#o.call('DELETE', `notes/${id}`)
    } catch (e) {
      if ((e as ApiError).status === 401) this.#o.onSignedOut()
      // A note that never reached the server can be deleted without it.
      if (note && (note.rev > 0 || note.values.name?.trim())) throw e
    }
    this.#notes.delete(id)
    this.#forget(id)
    this.#emit()
  }

  #schedule(ms: number) {
    clearTimeout(this.#timer)
    this.#timer = setTimeout(() => void this.flush(), ms)
  }

  /** Sends what is waiting. Resolves when done or when it has to be tried again later. */
  async flush(): Promise<void> {
    clearTimeout(this.#timer)
    while (this.#running) await this.#running
    this.#running = this.#send()
    try {
      await this.#running
    } finally {
      this.#running = null
    }
  }

  async #send(): Promise<void> {
    let refused = ''
    for (const id of [...this.#pending]) {
      const sent = this.#notes.get(id)
      if (!sent?.values.name?.trim()) continue // Waits on this device until it has a name.
      try {
        const { note } = await this.#o.call<{ note: Note }>('PUT', `notes/${id}`, {
          rev: sent.rev, client: this.#client, createdAt: sent.createdAt, values: sent.values, grapes: sent.grapes,
        })
        const now = this.#notes.get(id)
        if (now === sent) {
          this.#notes.set(id, note)
          this.#forget(id)
        } else if (now) {
          this.#keep({ ...now, rev: note.rev }) // Changed again while it was being sent.
          this.#schedule(this.#o.delay)
        }
      } catch (e) {
        const { status, message } = e as ApiError
        if (status === 401) {
          this.#emit('offline')
          return this.#o.onSignedOut()
        }
        if (status === 409) {
          await this.#split(id)
          continue
        }
        if (status === 400 || status === 413) {
          refused = message
          continue
        }
        this.#emit('offline')
        return this.#schedule(this.#o.retry)
      }
    }
    const waiting = [...this.#pending].some((id) => this.#notes.get(id)?.values.name?.trim())
    this.#emit(refused ? 'refused' : waiting ? 'saving' : 'saved', refused)
  }

  /** The note changed on another device too: keep that version, and keep ours as a copy. */
  async #split(id: string) {
    const ours = this.#notes.get(id)!
    const copy: Note = { ...ours, id: crypto.randomUUID(), rev: 0, values: { ...ours.values, name: `${ours.values.name!.slice(0, 280)} (copy)` } }
    this.#keep(copy)
    this.#notes.delete(id)
    this.#forget(id)
    this.#emit('saving')
    this.onSplit(id, copy.id)
    const { notes } = await this.#o.call<{ notes: Note[] }>('GET', 'notes').catch(() => ({ notes: [] as Note[] }))
    for (const n of notes) if (!this.#pending.has(n.id)) this.#notes.set(n.id, n)
    this.#schedule(0)
  }
  /** Told when an open note continues as a copy. */
  onSplit: (oldId: string, copyId: string) => void = () => {}

  unsaved(): number {
    return this.#pending.size
  }
  stop() {
    clearTimeout(this.#timer)
  }
}
