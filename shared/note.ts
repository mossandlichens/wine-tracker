// What a tasting note contains. The terms follow the WSET Level 3 Systematic
// Approach to Tasting Wine, issue 2, 2022. The spec in Confluence lists the same fields.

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

const scale = (low: string, high: string) => [low, 'Medium(-)', 'Medium', 'Medium(+)', high]
const pick = (id: string, label: string, options: readonly string[]): Field => ({ id, label, kind: 'pick', options })
const text = (id: string, label: string, hint = ''): Field => ({ id, label, kind: 'text', hint })
const comments = (section: string): Field => ({
  id: `${section}Comments`, label: 'My comments', kind: 'long', hint: 'Anything else you want to remember',
})

export const TYPES = ['White', 'Rosé', 'Red', 'Sparkling', 'Fortified'] as const
export const QUALITY = ['Faulty', 'Poor', 'Acceptable', 'Good', 'Very good', 'Outstanding'] as const
const WHITE = ['Lemon-green', 'Lemon', 'Gold', 'Amber', 'Brown']
const ROSE = ['Pink', 'Salmon', 'Orange']
const RED = ['Purple', 'Ruby', 'Garnet', 'Tawny', 'Brown']
const ALL_COLOURS = [...new Set([...WHITE, ...ROSE, ...RED])]

const PRIMARY = 'fruit, flowers, herbs, spice'
const SECONDARY = 'yeast, butter, oak'
const TERTIARY = 'nuts, dried fruit, leather, honey'

export const SECTIONS: readonly Section[] = [
  {
    id: 'wine', label: 'Wine', fields: [
      text('name', 'Name', 'Required'),
      pick('type', 'Type', TYPES),
      text('producer', 'Producer'),
      { ...text('country', 'Country'), suggest: true },
      { ...text('region', 'Region'), suggest: true },
      { id: 'grapes', label: 'Grapes', kind: 'grapes', hint: 'Type a grape, then Add' },
      text('vintage', 'Vintage', 'Year, or NV'),
      { id: 'tasted', label: 'Date tasted', kind: 'date' },
      comments('wine'),
    ],
  },
  {
    id: 'look', label: 'Look', fields: [
      pick('clarity', 'Clarity', ['Clear', 'Hazy']),
      pick('lookIntensity', 'Intensity', ['Pale', 'Medium', 'Deep']),
      pick('colour', 'Colour', ALL_COLOURS),
      text('lookOther', 'Other observations', 'legs, deposit, pétillance, bubbles'),
      comments('look'),
    ],
  },
  {
    id: 'nose', label: 'Nose', fields: [
      pick('condition', 'Condition', ['Clean', 'Unclean']),
      pick('noseIntensity', 'Intensity', scale('Light', 'Pronounced')),
      text('nosePrimary', 'Primary aromas', PRIMARY),
      text('noseSecondary', 'Secondary aromas', SECONDARY),
      text('noseTertiary', 'Tertiary aromas', TERTIARY),
      pick('development', 'Development', ['Youthful', 'Developing', 'Fully developed', 'Tired/past its best']),
      comments('nose'),
    ],
  },
  {
    id: 'palate', label: 'Palate', fields: [
      pick('sweetness', 'Sweetness', ['Dry', 'Off-dry', 'Medium-dry', 'Medium-sweet', 'Sweet', 'Luscious']),
      pick('acidity', 'Acidity', scale('Low', 'High')),
      pick('tannin', 'Tannin', scale('Low', 'High')),
      pick('alcohol', 'Alcohol', ['Low', 'Medium', 'High']),
      pick('body', 'Body', scale('Light', 'Full')),
      pick('mousse', 'Mousse', ['Delicate', 'Creamy', 'Aggressive']),
      pick('flavourIntensity', 'Flavour intensity', scale('Light', 'Pronounced')),
      text('palatePrimary', 'Primary flavours', PRIMARY),
      text('palateSecondary', 'Secondary flavours', SECONDARY),
      text('palateTertiary', 'Tertiary flavours', TERTIARY),
      pick('finish', 'Finish', scale('Short', 'Long')),
      comments('palate'),
    ],
  },
  {
    id: 'conclusion', label: 'Conclusion', fields: [
      pick('quality', 'Quality level', QUALITY),
      { id: 'qualityReasons', label: 'Why this quality level?', kind: 'long', hint: 'balance, length, intensity, complexity' },
      pick('readiness', 'Readiness for drinking', [
        'Too young',
        'Can drink now, but has potential for ageing',
        'Drink now: not suitable for ageing or further ageing',
        'Too old',
      ]),
      comments('conclusion'),
    ],
  },
]

/** The fields to show for one note: mousse and colour depend on the type of wine. */
export function fieldsFor(section: Section, values: Values): Field[] {
  return section.fields.flatMap((f): Field[] => {
    if (f.id === 'mousse' && values.type !== 'Sparkling' && !values.mousse) return []
    if (f.id === 'colour') {
      const byType: Record<string, string[]> = { White: WHITE, Rosé: ROSE, Red: RED }
      const options = byType[values.type ?? ''] ?? ALL_COLOURS
      // A colour picked before the type was changed stays visible, so it can be corrected.
      const chosen = values.colour
      return [{ ...f, options: chosen && !options.includes(chosen) ? [...options, chosen] : options }]
    }
    return [f]
  })
}

const FIELDS = new Map(SECTIONS.flatMap((s) => s.fields.map((f) => [f.id, f] as const)))
const MAX = { pick: 100, text: 300, long: 5000, date: 10, grapes: 0 } as const
const isDate = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s)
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
