import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { readPassword, savePassword } from '../server/mail-password.ts'

const PASSWORD = 'gehe1m & "schön" $x'
const setup = () => {
  const dir = mkdtempSync(join(tmpdir(), 'wt-'))
  return { encrypted: join(dir, 'data', 'p.enc'), key: join(dir, 'key', 'k') }
}

test('the mail password is stored encrypted, for this user only, and can be read back and replaced', () => {
  const files = setup()
  assert.equal(readPassword(files), null)
  savePassword(files, PASSWORD)
  assert.equal(readPassword(files), PASSWORD)
  assert.equal(readFileSync(files.encrypted).includes('gehe1m'), false)
  for (const file of [files.encrypted, files.key]) assert.equal(statSync(file).mode & 0o777, 0o600)
  savePassword(files, 'new')
  assert.equal(readPassword(files), 'new')
})

test('the stored password is of no use without its own key, or when changed', () => {
  const [a, b] = [setup(), setup()]
  savePassword(a, PASSWORD)
  savePassword(b, PASSWORD)
  assert.throws(() => readPassword({ encrypted: a.encrypted, key: b.key }))
  const data = readFileSync(a.encrypted)
  data[data.length - 1]! ^= 1
  writeFileSync(a.encrypted, data)
  assert.throws(() => readPassword(a))
  rmSync(b.key)
  assert.throws(() => readPassword(b))
})
