import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { openDatabase, type DatabaseHandle } from '../db'
import { createJsonCache } from './cache'

let workdir: string | null = null
let handle: DatabaseHandle | null = null

function setup() {
  workdir = mkdtempSync(join(tmpdir(), 'yumiko-cache-'))
  handle = openDatabase({ filePath: join(workdir, 'test.db'), migrationsFolder: join(import.meta.dirname, '../../../drizzle') })
  return createJsonCache(handle.db)
}

afterEach(() => {
  handle?.close()
  handle = null
  if (workdir) {
    rmSync(workdir, { recursive: true, force: true })
    workdir = null
  }
})

describe('кеш JSON', () => {
  it('сохраняет, читает и перезаписывает запись', () => {
    const cache = setup()
    expect(cache.get('feed')).toBeNull()

    cache.set('feed', '{"a":1}', 600, 1000)
    expect(cache.get('feed')).toEqual({ body: '{"a":1}', fetchedAt: 1000, expiresAt: 1600 })

    cache.set('feed', '{"a":2}', 60, 2000)
    expect(cache.get('feed')?.body).toBe('{"a":2}')
  })

  it('чистит только истёкшие записи', () => {
    const cache = setup()
    cache.set('old', '{}', 10, 100)
    cache.set('fresh', '{}', 1000, 100)

    cache.purgeExpired(500)

    expect(cache.get('old')).toBeNull()
    expect(cache.get('fresh')).not.toBeNull()
  })
})
