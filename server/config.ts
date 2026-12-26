import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { openDb } from './db.ts'

export const port = Number(process.env.PORT ?? 3000)
export const publicUrl = new URL(process.env.PUBLIC_URL ?? `http://localhost:${port}/`)
if (!publicUrl.pathname.endsWith('/')) publicUrl.pathname += '/'

export function openDataDb() {
  const dir = process.env.DATA_DIR ?? 'data'
  mkdirSync(dir, { recursive: true })
  return openDb(join(dir, 'wine-tracker.db'))
}
