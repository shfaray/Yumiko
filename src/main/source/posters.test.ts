import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openDatabase, type DatabaseHandle } from '../db'
import { createPosterCache, isPosterUrl } from './posters'

let workdir: string | null = null
let handle: DatabaseHandle | null = null

function setup(limitMb: number) {
  workdir = mkdtempSync(join(tmpdir(), 'yumiko-posters-'))
  handle = openDatabase({ filePath: join(workdir, 'test.db'), migrationsFolder: join(import.meta.dirname, '../../../drizzle') })
  const dir = join(workdir, 'posters')
  const fetchBinary = vi.fn(async () => ({ body: Buffer.from('image-bytes'), contentType: 'image/webp' }))
  const cache = createPosterCache({ db: handle.db, dir, limitMb, fetchBinary, now: () => 1000 })
  return { cache, fetchBinary, dir }
}

afterEach(() => {
  handle?.close()
  handle = null
  if (workdir) {
    rmSync(workdir, { recursive: true, force: true })
    workdir = null
  }
})

const URL_A = 'https://static.yani.tv/posters/medium/1.webp'

describe('кеш постеров', () => {
  it('скачивает один раз и переиспользует файл', async () => {
    const { cache, fetchBinary } = setup(500)

    const first = await cache.ensure(URL_A)
    const second = await cache.ensure(URL_A)

    expect(fetchBinary).toHaveBeenCalledTimes(1)
    expect(first.path).toBe(second.path)
    expect(existsSync(first.path)).toBe(true)
  })

  it('не пускает чужие URL', async () => {
    const { cache } = setup(500)
    expect(isPosterUrl('https://evil.example/poster.webp')).toBe(false)
    await expect(cache.ensure('https://evil.example/poster.webp')).rejects.toThrow('not allowed')
  })

  it('вытесняет постеры сверх лимита и удаляет строки', async () => {
    const { cache, dir } = setup(0)

    await cache.ensure(URL_A)

    expect(existsSync(dir) ? readdirSync(dir) : []).toEqual([])
  })

  it('clear удаляет строки и файлы', async () => {
    const { cache, dir } = setup(500)
    await cache.ensure(URL_A)

    cache.clear()

    expect(existsSync(dir) ? readdirSync(dir) : []).toEqual([])
  })
})
