import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/** The encrypted password and its key are kept in two places, so that a copy of one is of no use. */
export interface PasswordFiles { encrypted: string; key: string }

const write = (file: string, data: Buffer) => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(`${file}.new`, data, { mode: 0o600 })
  renameSync(`${file}.new`, file)
}

export function savePassword(files: PasswordFiles, password: string): void {
  if (!existsSync(files.key)) write(files.key, randomBytes(32))
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', readFileSync(files.key), iv)
  const text = Buffer.concat([cipher.update(password, 'utf8'), cipher.final()])
  write(files.encrypted, Buffer.concat([iv, cipher.getAuthTag(), text]))
}

/** Null when no password has been saved. Throws when it cannot be decrypted. */
export function readPassword(files: PasswordFiles): string | null {
  if (!existsSync(files.encrypted)) return null
  const data = readFileSync(files.encrypted)
  const decipher = createDecipheriv('aes-256-gcm', readFileSync(files.key), data.subarray(0, 12), { authTagLength: 16 })
  decipher.setAuthTag(data.subarray(12, 28))
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8')
}
