import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fromEarlierVersion, parseNoteData, SECTIONS, starsOf, type Note, type Values } from '../shared/note.ts'
import { distinct, EMPTY_QUERY, searchNotes } from '../shared/search.ts'

let n = 0
const note = (values: Values, grapes: string[] = []): Note => ({ id: String(++n), rev: 1, createdAt: `2027-01-01T00:00:0${n}Z`, values, grapes })
const notes = [
  note({ name: 'Provence', type: 'Rosé', country: 'France', region: 'Provence', tasted: '2027-01-01', smells: 'strawberry', rating: '3 stars' }, ['Grenache']),
  note({ name: 'Rías Baixas', type: 'White', country: 'Spain', tasted: '2027-01-03', tastingComments: 'Salty and fresh', rating: '4 stars' }, ['Albariño']),
  note({ name: 'Rioja', type: 'Red', country: 'Spain', region: 'Rioja', tasted: '2027-01-02', smells: 'strawberry, plum' }, ['Tempranillo', 'Grenache']),
]
const names = (q: Partial<typeof EMPTY_QUERY>) => searchNotes(notes, { ...EMPTY_QUERY, ...q }).map((x) => x.values.name)

test('shows the newest tasting first', () => assert.deepEqual(names({}), ['Rías Baixas', 'Rioja', 'Provence']))
test('ignores capitals and accents', () => {
  assert.deepEqual(names({ text: 'ROSE' }), ['Provence'])
  assert.deepEqual(names({ text: 'rias albarino' }), ['Rías Baixas'])
})
test('needs every word, in any field', () => {
  assert.deepEqual(names({ text: 'strawberry plum' }), ['Rioja'])
  assert.deepEqual(names({ text: 'salty' }), ['Rías Baixas'], 'comments')
  assert.deepEqual(names({ text: 'strawberry nothing' }), [])
})
test('filters combine with each other and with text', () => {
  assert.deepEqual(names({ place: 'Spain' }), ['Rías Baixas', 'Rioja'])
  assert.deepEqual(names({ place: 'Rioja' }), ['Rioja'])
  assert.deepEqual(names({ grape: 'Grenache', text: 'plum' }), ['Rioja'])
  assert.deepEqual(names({ rating: '3 stars', type: 'Rosé' }), ['Provence'])
})
test('distinct merges spellings', () => assert.deepEqual(distinct(['Rosé', 'rose', '', undefined, 'Albariño ']), ['Albariño', 'Rosé']))

test('field names are unique', () => {
  const ids = SECTIONS.flatMap((s) => s.fields.map((f) => f.id))
  assert.equal(new Set(ids).size, ids.length)
})
test('a rating is shown as stars', () => assert.deepEqual(['1 star', '4 stars'].map(starsOf), ['★☆☆☆☆', '★★★★☆']))
test('a note from an earlier version keeps everything, and what has no field moves to the comments', () => {
  const old = { values: { name: 'Port', type: 'Strong', region: 'Douro', firstOldField: 'plum', oldComments: 'Lovely' }, grapes: ['Touriga'] }
  const now = fromEarlierVersion(old)
  assert.deepEqual(now, { values: { name: 'Port', region: 'Douro', tastingComments: 'type: Strong\nfirst old field: plum\nold comments: Lovely' }, grapes: ['Touriga'] })
  assert.deepEqual(parseNoteData(now), now)
  assert.equal(fromEarlierVersion(now), now, 'and only once')
})
test('every section ends with a comments box', () => {
  for (const s of SECTIONS) assert.equal(s.fields.at(-1)!.label, 'My comments')
})
