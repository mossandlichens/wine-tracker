import { DatabaseSync } from 'node:sqlite'

export type Db = DatabaseSync

// Each entry moves the database one version up. Only ever add to the end.
const MIGRATIONS = [`
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    password TEXT NOT NULL,
    is_owner INTEGER NOT NULL DEFAULT 0,
    disabled INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE links (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL CHECK (kind IN ('owner', 'invite', 'reset')),
    label TEXT NOT NULL,
    user_id TEXT REFERENCES users(id),
    expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id),
    expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE notes (
    user_id TEXT NOT NULL REFERENCES users(id),
    id TEXT NOT NULL,
    rev INTEGER NOT NULL,
    client TEXT NOT NULL,
    created_at TEXT NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (user_id, id)
  ) STRICT;
`, `
  ALTER TABLE links RENAME TO old_links;
  CREATE TABLE links (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL CHECK (kind IN ('owner', 'sign-up', 'reset')),
    label TEXT NOT NULL,
    user_id TEXT REFERENCES users(id),
    expires_at INTEGER NOT NULL
  ) STRICT;
  INSERT INTO links SELECT * FROM old_links WHERE kind IN ('owner', 'reset');
  DROP TABLE old_links;
`]

export function openDb(file: string): Db {
  const db = new DatabaseSync(file)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;')
  const { user_version: version } = db.prepare('PRAGMA user_version').get() as { user_version: number }
  for (let v = version; v < MIGRATIONS.length; v++) {
    transaction(db, () => {
      db.exec(MIGRATIONS[v]!)
      db.exec(`PRAGMA user_version = ${v + 1}`)
    })
  }
  return db
}

export function transaction<T>(db: Db, work: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = work()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
