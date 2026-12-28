import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { SECTIONS, type Note } from './note.ts'

type ExportedNote = Omit<Note, 'rev'>
const BACKUP = 'wine-tracker.json'
const MAX_SIZE = 50 * 1024 * 1024

function noteText({ values, grapes }: ExportedNote): string {
  const parts = SECTIONS.map(({ label, fields }) => {
    const lines = fields.flatMap((f) => {
      const value = f.kind === 'grapes' ? grapes.join(', ') : values[f.id]
      if (!value || f.id === 'name') return []
      const label = /\?$/.test(f.label) ? f.label : `${f.label}:`
      return [f.kind === 'long' ? `${label}\n${value}` : `${label} ${value}`]
    })
    return lines.length ? `${label.toUpperCase()}\n${lines.join('\n')}\n` : ''
  })
  return [`${values.name}\n`, ...parts.filter(Boolean)].join('\n')
}

/** A zip with a text file for each note to read, and the backup file to restore from. */
export function exportZip(backup: { notes: ExportedNote[] }): Uint8Array<ArrayBuffer> {
  const files: Record<string, Uint8Array> = { [BACKUP]: strToU8(JSON.stringify(backup, null, 2)) }
  const taken = new Set<string>()
  for (const note of backup.notes) {
    // Without the characters that Windows does not allow in file names.
    const name = [...note.values.name!.replace(/[\\/:*?"<>|\p{Cc}]/gu, '-').trim()].slice(0, 60).join('')
    const title = `${note.values.tasted || note.createdAt.slice(0, 10)} ${name}`
    let file = title
    for (let n = 2; taken.has(file.toLowerCase()); n++) file = `${title} (${n})`
    taken.add(file.toLowerCase())
    files[`notes/${file}.txt`] = strToU8(noteText(note))
  }
  return zipSync(files)
}

/** Reads the backup out of an exported zip, or out of a backup file on its own. */
export function readBackup(file: Uint8Array): unknown {
  try {
    const isZip = file[0] === 0x50 && file[1] === 0x4b
    const json = isZip ? unzipSync(file, { filter: (f) => f.name === BACKUP && f.originalSize <= MAX_SIZE })[BACKUP]! : file
    return JSON.parse(strFromU8(json))
  } catch {
    throw new Error('This file is not a Wine Tracker backup.')
  }
}
