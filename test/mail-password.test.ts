import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { readPassword } from '../server/mail-password.ts'

const PASSWORD = ' gehe1m & "schön" \\ $x'

// The same OpenSSL commands as in the README.
function setup(input = PASSWORD): [file: string, key: string] {
  const file = join(mkdtempSync(join(tmpdir(), 'wt-')), 'mail-password.enc')
  const key = execFileSync('openssl', ['rand', '-hex', '32'], { encoding: 'utf8' }).trim()
  execFileSync('openssl', ['enc', '-aes-256-cbc', '-pbkdf2', '-a', '-pass', 'env:MAIL_KEY', '-out', file], { input, env: { ...process.env, MAIL_KEY: key } })
  return [file, key]
}

test('a password encrypted with OpenSSL can be read', () => {
  assert.equal(readPassword(...setup()), PASSWORD)
  assert.equal(readPassword(...setup(`${PASSWORD}\n`)), PASSWORD, 'without the line end that echo adds')
  assert.equal(readPassword(...setup('x'.repeat(200))), 'x'.repeat(200), 'over several lines')
})

test('no file or an empty one means no password, and a wrong key or file does not give the password away', () => {
  const [[file, key], [, otherKey]] = [setup(), setup()]
  assert.equal(readPassword(`${file}-none`, key), null)
  let wrong: string | null = null
  try {
    wrong = readPassword(file, otherKey)
  } catch { /* Usually it cannot be decrypted at all. */ }
  assert.notEqual(wrong, PASSWORD)
  writeFileSync(file, PASSWORD)
  assert.throws(() => readPassword(file, key))
  writeFileSync(file, '')
  assert.equal(readPassword(file, key), null)
})
