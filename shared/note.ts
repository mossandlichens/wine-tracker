// What a tasting note contains, in everyday words. The spec in Confluence lists the same fields.

export type Values = Record<string, string>
export interface NoteData {
  values: Values
  grapes: string[]
}
export interface Note extends NoteData {
  id: string
  /** Goes up by one with every save on the server. 0 means never saved there. */
  rev: number
  createdAt: string
}

export type FieldKind = 'pick' | 'text' | 'long' | 'date' | 'grapes'
export interface Field {
  id: string
  label: string
  kind: FieldKind
  options?: readonly string[]
  hint?: string
  /** Offer values used in earlier notes. */
  suggest?: boolean
}
export interface Section {
  id: string
  label: string
  fields: readonly Field[]
}

const pick = (id: string, label: string, options: readonly string[]): Field => ({ id, label, kind: 'pick', options })
const text = (id: string, label: string, hint = ''): Field => ({ id, label, kind: 'text', hint })
const long = (id: string, label: string, hint = ''): Field => ({ id, label, kind: 'long', hint })
const comments = (section: string) => long(`${section}Comments`, 'My comments', 'Anything else you want to remember')

export const TYPES = ['White', 'Rosé', 'Red', 'Sparkling', 'Other'] as const
export const RATINGS = ['1 star', '2 stars', '3 stars', '4 stars', '5 stars'] as const
export const starsOf = (rating: string) => '★'.repeat(parseInt(rating)).padEnd(RATINGS.length, '☆')

export const SECTIONS: readonly Section[] = [
  {
    id: 'wine', label: 'Wine', fields: [
      text('name', 'Name', 'Required'),
      pick('type', 'Type', TYPES),
      text('producer', 'Producer'),
      { ...text('country', 'Country'), suggest: true },
      { ...text('region', 'Region'), suggest: true },
      { id: 'grapes', label: 'Grapes', kind: 'grapes', hint: 'Type a grape, then Add' },
      text('vintage', 'Year'),
      { id: 'tasted', label: 'Date tasted', kind: 'date' },
      comments('wine'),
    ],
  },
  {
    id: 'tasting', label: 'Tasting', fields: [
      long('looks', 'How does it look?', 'such as golden, bright, bubbly'),
      long('smells', 'How does it smell?', 'such as lemon, roses, toast'),
      long('tastes', 'How does it taste?', 'such as juicy, sour, like cherries'),
      comments('tasting'),
    ],
  },
  {
    id: 'verdict', label: 'Verdict', fields: [
      pick('rating', 'My rating', RATINGS),
      pick('again', 'Would I drink it again?', ['Yes', 'Maybe', 'No']),
      comments('verdict'),
    ],
  },
]

const FIELDS = new Map(SECTIONS.flatMap((s) => s.fields.map((f) => [f.id, f] as const)))
export const MAX = { pick: 100, text: 300, long: 40_000, date: 10, grapes: 0 } as const
const isDate = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s)
}

/** Moves what the current form has no place for, from notes of an earlier version, into the comments. */
export function fromEarlierVersion<T extends NoteData>(note: T): T {
  const values: Values = {}
  const moved: string[] = []
  for (const [id, value] of Object.entries(note.values)) {
    const field = FIELDS.get(id)
    if (field && (field.kind !== 'pick' || !value || field.options!.includes(value))) values[id] = value
    else if (value) moved.push(`${id.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`)}: ${value}`)
  }
  if (moved.length === 0) return note
  values.tastingComments = [values.tastingComments, ...moved].filter(Boolean).join('\n')
  return { ...note, values }
}

/** Checks data from outside and returns a clean copy. Throws an Error that a person can read. */
export function parseNoteData(input: unknown): NoteData {
  const raw = input as Partial<NoteData> | null
  if (!raw || typeof raw !== 'object' || !raw.values || typeof raw.values !== 'object' || Array.isArray(raw.values)) {
    throw new Error('This is not a tasting note.')
  }
  const values: Values = {}
  for (const [id, value] of Object.entries(raw.values)) {
    const field = FIELDS.get(id)
    if (!field || field.kind === 'grapes') throw new Error(`Unknown field: ${id.slice(0, 40)}`)
    if (typeof value !== 'string') throw new Error(`${field.label} must be text.`)
    if (value === '') continue
    if (value.length > MAX[field.kind]) throw new Error(`${field.label} is too long.`)
    if (field.kind === 'pick' && !field.options!.includes(value)) throw new Error(`${field.label} has an unknown choice.`)
    if (field.kind === 'date' && !isDate(value)) throw new Error(`${field.label} is not a date.`)
    values[id] = value
  }
  if (!values.name?.trim()) throw new Error('The wine needs a name.')
  const grapes = raw.grapes ?? []
  if (!Array.isArray(grapes) || grapes.length > 30 || grapes.some((g) => typeof g !== 'string' || !g.trim() || g.length > 100)) {
    throw new Error('Grapes must be a short list of names.')
  }
  return { values, grapes: [...new Set(grapes.map((g) => g.trim()))] }
}
