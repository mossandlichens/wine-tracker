import assert from 'node:assert/strict'
import { test } from 'node:test'
import { strFromU8, unzipSync, zipSync } from 'fflate'
import { exportZip, readBackup } from '../shared/export.ts'

const note = (id: string, values: Record<string, string>, grapes: string[] = []) => ({ id, createdAt: '2027-01-02T10:00:00.000Z', values, grapes })
const backup = {
  format: 'wine-tracker', version: 1,
  notes: [
    note('a', { name: 'Rías Baixas', tasted: '2027-01-05', acidity: 'High', noseComments: 'Smells like\nthe sea' }, ['Albariño', 'Loureiro']),
    note('b', { name: '../a/b: "c"?' }),
    note('c', { name: 'Rioja' }),
    note('d', { name: 'RIOJA' }),
  ],
}

test('the zip has a readable file for each note, with safe and different names', () => {
  const files = unzipSync(exportZip(backup))
  assert.deepEqual(Object.keys(files).sort(), [
    'notes/2027-01-02 ..-a-b- -c--.txt', 'notes/2027-01-02 RIOJA (2).txt', 'notes/2027-01-02 Rioja.txt', 'notes/2027-01-05 Rías Baixas.txt', 'wine-tracker.json',
  ])
  assert.equal(strFromU8(files['notes/2027-01-05 Rías Baixas.txt']!), `Rías Baixas

WINE
Grapes: Albariño, Loureiro
Date tasted: 2027-01-05

NOSE
My comments:
Smells like
the sea

PALATE
Acidity: High
`)
})

test('the zip, and an older backup file, can be read back', () => {
  assert.deepEqual(readBackup(exportZip(backup)), backup)
  assert.deepEqual(readBackup(new TextEncoder().encode(JSON.stringify(backup))), backup)
})

test('other files are refused with a clear message', () => {
  for (const file of [zipSync({ 'x.txt': new Uint8Array(3) }), new Uint8Array([0x50, 0x4b, 1]), new TextEncoder().encode('hello'), new Uint8Array()]) {
    assert.throws(() => readBackup(file), /not a Wine Tracker backup/)
  }
})
