import { createDecipheriv, pbkdf2Sync } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'

/** The encrypted password and its key are kept in two places, so that a copy of one is of no use. */
export interface PasswordFiles { encrypted: string; key: string }

/**
 * Reads a file made with: openssl enc -aes-256-cbc -pbkdf2 -a -pass file:mail.key
 * Null when there is no such file. Throws when the key does not fit.
 */
export function readPassword(files: PasswordFiles): string | null {
  if (!existsSync(files.encrypted)) return null
  const data = Buffer.from(readFileSync(files.encrypted, 'utf8'), 'base64')
  if (data.subarray(0, 8).toString('latin1') !== 'Salted__') throw new Error('Not a file made by openssl enc')
  // Like OpenSSL: the first line of the key file, and 10,000 rounds.
  const secret = readFileSync(files.key, 'utf8').split(/\r?\n/)[0]!
  const derived = pbkdf2Sync(secret, data.subarray(8, 16), 10_000, 48, 'sha256')
  const decipher = createDecipheriv('aes-256-cbc', derived.subarray(0, 32), derived.subarray(32))
  return Buffer.concat([decipher.update(data.subarray(16)), decipher.final()]).toString('utf8').replace(/\r?\n$/, '')
}
