import type { Note } from './note.ts'

export interface Query {
  text: string
  type: string
  grape: string
  place: string
  quality: string
}
export const EMPTY_QUERY: Query = { text: '', type: '', grape: '', place: '', quality: '' }

/** Lower case and without accents, so "rose" finds "Rosé". */
export const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const same = (a: string | undefined, b: string) => plain((a ?? '').trim()) === plain(b.trim())

export function searchNotes(notes: readonly Note[], q: Query): Note[] {
  const words = plain(q.text).split(/\s+/).filter(Boolean)
  return notes
    .filter((n) => {
      if (q.type && n.values.type !== q.type) return false
      if (q.quality && n.values.quality !== q.quality) return false
      if (q.grape && !n.grapes.some((g) => same(g, q.grape))) return false
      if (q.place && !same(n.values.country, q.place) && !same(n.values.region, q.place)) return false
      if (words.length === 0) return true
      const all = plain([...Object.values(n.values), ...n.grapes].join('\n'))
      return words.every((w) => all.includes(w))
    })
    .sort((a, b) => (b.values.tasted ?? '').localeCompare(a.values.tasted ?? '') || b.createdAt.localeCompare(a.createdAt))
}

/** Distinct values, ignoring capitals and accents, in alphabetical order. */
export function distinct(values: Iterable<string | undefined>): string[] {
  const seen = new Map<string, string>()
  for (const v of values) {
    const t = v?.trim()
    if (t && !seen.has(plain(t))) seen.set(plain(t), t)
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b))
}
