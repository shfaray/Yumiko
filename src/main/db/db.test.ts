import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sql } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { openDatabase } from './index'
import { appMeta } from './schema'

const MIGRATIONS_FOLDER = join(import.meta.dirname, '../../../drizzle')

let workdir: string | null = null

afterEach(() => {
  if (workdir) {
    rmSync(workdir, { recursive: true, force: true })
    workdir = null
  }
})

describe('база данных', () => {
  it('применяет миграции при открытии и читает служебную таблицу', () => {
    workdir = mkdtempSync(join(tmpdir(), 'yumiko-db-'))
    const handle = openDatabase({ filePath: join(workdir, 'test.db'), migrationsFolder: MIGRATIONS_FOLDER })

    try {
      handle.db.insert(appMeta).values({ key: 'stage', value: '1' }).run()
      const rows = handle.db.select().from(appMeta).all()
      expect(rows).toEqual([{ key: 'stage', value: '1' }])

      const tables = handle.db.all<{ name: string }>(
        sql`select name from sqlite_master where type = 'table' and name not like 'sqlite_%'`
      )
      expect(tables.map((table) => table.name)).toContain('app_meta')
    } finally {
      handle.close()
    }
  })

  it('повторное открытие не ломается на уже применённых миграциях', () => {
    workdir = mkdtempSync(join(tmpdir(), 'yumiko-db-'))
    const filePath = join(workdir, 'test.db')

    openDatabase({ filePath, migrationsFolder: MIGRATIONS_FOLDER }).close()
    const second = openDatabase({ filePath, migrationsFolder: MIGRATIONS_FOLDER })

    try {
      expect(second.db.select().from(appMeta).all()).toEqual([])
    } finally {
      second.close()
    }
  })
})
