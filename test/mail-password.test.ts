import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { readPassword } from '../server/mail-password.ts'

const PASSWORD = ' gehe1m & "schön" \\ $x'

// The same OpenSSL commands as in the README.
function setup(input = PASSWORD) {
  const dir = mkdtempSync(join(tmpdir(), 'wt-'))
  const files = { encrypted: join(dir, 'mail-password.enc'), key: join(dir, 'mail.key') }
  execFileSync('openssl', ['rand', '-hex', '-out', files.key, '32'])
  execFileSync('openssl', ['enc', '-aes-256-cbc', '-pbkdf2', '-a', '-pass', `file:${files.key}`, '-out', files.encrypted], { input })
  return files
}

test('a password encrypted with OpenSSL can be read', () => {
  assert.equal(readPassword(setup()), PASSWORD)
  assert.equal(readPassword(setup(`${PASSWORD}\n`)), PASSWORD, 'without the line end that echo adds')
  assert.equal(readPassword(setup('x'.repeat(200))), 'x'.repeat(200), 'over several lines')
})

test('no file means no password, and a wrong key or file does not give the password away', () => {
  const [a, b] = [setup(), setup()]
  assert.equal(readPassword({ encrypted: `${a.encrypted}-none`, key: a.key }), null)
  let wrong: string | null = null
  try {
    wrong = readPassword({ encrypted: a.encrypted, key: b.key })
  } catch { /* Usually it cannot be decrypted at all. */ }
  assert.notEqual(wrong, PASSWORD)
  writeFileSync(a.encrypted, PASSWORD)
  assert.throws(() => readPassword(a))
})
