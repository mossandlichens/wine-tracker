import { fromEarlierVersion, parseNoteData, type Note, type NoteData } from '../shared/note.ts'
import { transaction, type Db } from './db.ts'

interface NoteRow { id: string; rev: number; client: string; created_at: string; data: string }
const toNote = (r: NoteRow): Note => ({ id: r.id, rev: r.rev, createdAt: r.created_at, ...(JSON.parse(r.data) as NoteData) })

// Every query here takes the member's id, so one member can never reach another's notes.
const find = (db: Db, userId: string, id: string) =>
  db.prepare('SELECT * FROM notes WHERE user_id = ? AND id = ?').get(userId, id) as NoteRow | undefined

export function listNotes(db: Db, userId: string): Note[] {
  return (db.prepare('SELECT * FROM notes WHERE user_id = ? ORDER BY created_at').all(userId) as unknown as NoteRow[]).map(toNote)
}

export interface SaveInput { rev: number; client: string; createdAt: string; data: NoteData }
export type SaveResult = { ok: true; note: Note } | { ok: false }

/**
 * Saves a note if the writer saw the latest version. A writer may also overwrite its own
 * last save, because the answer to that save can be lost with the connection.
 */
export function saveNote(db: Db, userId: string, id: string, input: SaveInput): SaveResult {
  return transaction(db, (): SaveResult => {
    const old = find(db, userId, id)
    const data = JSON.stringify(input.data)
    if (old) {
      if (old.data === data) return { ok: true, note: toNote(old) }
      if (old.rev !== input.rev && old.client !== input.client) return { ok: false }
      db.prepare('UPDATE notes SET rev = rev + 1, client = ?, data = ? WHERE user_id = ? AND id = ?').run(input.client, data, userId, id)
    } else {
      // The note was deleted on another device after this writer last saw it.
      if (input.rev > 0) return { ok: false }
      db.prepare('INSERT INTO notes (user_id, id, rev, client, created_at, data) VALUES (?, ?, 1, ?, ?, ?)')
        .run(userId, id, input.client, input.createdAt, data)
    }
    return { ok: true, note: toNote(find(db, userId, id)!) }
  })
}

export function deleteNote(db: Db, userId: string, id: string): void {
  db.prepare('DELETE FROM notes WHERE user_id = ? AND id = ?').run(userId, id)
}

export interface Backup { format: 'wine-tracker'; version: 1; exportedAt: string; notes: Omit<Note, 'rev'>[] }

export function exportNotes(db: Db, userId: string): Backup {
  return {
    format: 'wine-tracker', version: 1, exportedAt: new Date().toISOString(),
    notes: listNotes(db, userId).map(({ rev: _, ...note }) => note),
  }
}

export const isId = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id)
export const isTime = (t: unknown): t is string => typeof t === 'string' && t.length <= 30 && !Number.isNaN(Date.parse(t))

/** Adds the notes of a backup. Notes that still exist are left as they are. All or nothing. */
export function importNotes(db: Db, userId: string, input: unknown): { added: number; skipped: number } {
  const backup = input as Partial<Backup> | null
  if (backup?.format !== 'wine-tracker' || backup.version !== 1 || !Array.isArray(backup.notes)) {
    throw new Error('This file is not a Wine Tracker backup.')
  }
  const notes = backup.notes.map((n, i) => {
    if (!isId(n?.id) || !isTime(n.createdAt)) throw new Error(`Note ${i + 1} in this file is damaged.`)
    try {
      return { id: n.id, createdAt: n.createdAt, data: JSON.stringify(parseNoteData(n.values ? fromEarlierVersion(n) : n)) }
    } catch (e) {
      throw new Error(`Note ${i + 1} in this file: ${(e as Error).message}`)
    }
  })
  return transaction(db, () => {
    const insert = db.prepare("INSERT OR IGNORE INTO notes (user_id, id, rev, client, created_at, data) VALUES (?, ?, 1, 'import', ?, ?)")
    let added = 0
    for (const n of notes) added += Number(insert.run(userId, n.id, n.createdAt, n.data).changes)
    return { added, skipped: notes.length - added }
  })
}
