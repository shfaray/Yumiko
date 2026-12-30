import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'

export interface OpenDatabaseOptions {
  filePath: string
  migrationsFolder: string
}

export type YumikoDatabase = ReturnType<typeof drizzle>

export interface DatabaseHandle {
  db: YumikoDatabase
  close: () => void
}

/** Открывает SQLite и применяет миграции до открытия окна. */
export function openDatabase({ filePath, migrationsFolder }: OpenDatabaseOptions): DatabaseHandle {
  if (filePath !== ':memory:') {
    mkdirSync(dirname(filePath), { recursive: true })
  }

  const sqlite = new Database(filePath)
  sqlite.pragma('journal_mode = WAL')
  sqlite.pragma('foreign_keys = ON')

  const db = drizzle(sqlite)
  migrate(db, { migrationsFolder })

  return {
    db,
    close: () => sqlite.close()
  }
}
