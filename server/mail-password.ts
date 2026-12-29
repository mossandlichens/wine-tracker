import { createDecipheriv, pbkdf2Sync } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'

/**
 * Reads a file made with: openssl enc -aes-256-cbc -pbkdf2 -a -pass env:MAIL_KEY
 * Null when there is no such file, or an empty one. Throws when the key does not fit.
 */
export function readPassword(file: string, key: string): string | null {
  const content = existsSync(file) ? readFileSync(file, 'utf8').trim() : ''
  if (!content) return null
  const data = Buffer.from(content, 'base64')
  if (data.subarray(0, 8).toString('latin1') !== 'Salted__') throw new Error('Not a file made by openssl enc')
  // OpenSSL uses 10,000 rounds.
  const derived = pbkdf2Sync(key, data.subarray(8, 16), 10_000, 48, 'sha256')
  const decipher = createDecipheriv('aes-256-cbc', derived.subarray(0, 32), derived.subarray(32))
  return Buffer.concat([decipher.update(data.subarray(16)), decipher.final()]).toString('utf8').replace(/\r?\n$/, '')
}
