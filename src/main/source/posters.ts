import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { eq } from 'drizzle-orm'
import type { YumikoDatabase } from '../db'
import { posterCache } from '../db/schema'
import type { fetchBinary as FetchBinary } from './http'

export interface PosterFile {
  path: string
  contentType: string
}

export interface PosterCache {
  ensure: (url: string) => Promise<PosterFile>
  clear: () => void
}

const EXTENSIONS: Record<string, string> = {
  'image/webp': '.webp',
  'image/avif': '.avif',
  'image/jpeg': '.jpg',
  'image/png': '.png'
}

const CONTENT_TYPES: Record<string, string> = {
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.jpg': 'image/jpeg',
  '.png': 'image/png'
}

const MAX_POSTER_BYTES = 10 * 1024 * 1024

export function isPosterUrl(url: string): boolean {
  return /^https:\/\/static\.yani\.tv\/posters\//.test(url)
}

export function createPosterCache({
  db,
  dir,
  limitMb,
  fetchBinary,
  now = () => Math.floor(Date.now() / 1000)
}: {
  db: YumikoDatabase
  dir: string
  limitMb: number | (() => number)
  fetchBinary: typeof FetchBinary
  now?: () => number
}): PosterCache {
  const limitBytes = (): number => (typeof limitMb === 'function' ? limitMb() : limitMb) * 1024 * 1024

  function fileFor(url: string, contentType: string): string {
    return join(dir, `${createHash('sha256').update(url).digest('hex')}${EXTENSIONS[contentType] ?? '.bin'}`)
  }

  function existing(url: string): PosterFile | null {
    const row = db.select().from(posterCache).where(eq(posterCache.url, url)).get()
    if (!row || !existsSync(row.path)) {
      if (row) {
        db.delete(posterCache).where(eq(posterCache.url, url)).run()
      }
      return null
    }
    db.update(posterCache).set({ lastUsedAt: now() }).where(eq(posterCache.url, url)).run()
    return { path: row.path, contentType: CONTENT_TYPES[extname(row.path)] ?? 'application/octet-stream' }
  }

  function trim(): void {
    const rows = db.select().from(posterCache).all().sort((left, right) => right.lastUsedAt - left.lastUsedAt)
    let total = 0
    const limit = limitBytes()
    for (const row of rows) {
      total += row.bytes
      if (total <= limit) {
        continue
      }
      db.delete(posterCache).where(eq(posterCache.url, row.url)).run()
      rmSync(row.path, { force: true })
    }
  }

  return {
    ensure: async (url) => {
      if (!isPosterUrl(url)) {
        throw new Error('poster url is not allowed')
      }
      const cached = existing(url)
      if (cached) {
        return cached
      }

      const { body, contentType } = await fetchBinary(url)
      if (body.byteLength > MAX_POSTER_BYTES) {
        throw new Error('poster is too large')
      }

      mkdirSync(dir, { recursive: true })
      const path = fileFor(url, contentType)
      const tmpPath = `${path}.tmp`
      writeFileSync(tmpPath, body)
      renameSync(tmpPath, path)

      db.insert(posterCache)
        .values({ url, path, bytes: body.byteLength, width: 0, lastUsedAt: now() })
        .onConflictDoUpdate({ target: posterCache.url, set: { path, bytes: body.byteLength, lastUsedAt: now() } })
        .run()
      trim()

      return { path, contentType }
    },

    clear: () => {
      const rows = db.select().from(posterCache).all()
      db.delete(posterCache).run()
      for (const row of rows) {
        rmSync(row.path, { force: true })
      }
      if (existsSync(dir)) {
        for (const entry of readdirSync(dir)) {
          const path = join(dir, entry)
          if (statSync(path).isFile()) {
            rmSync(path, { force: true })
          }
        }
      }
    }
  }
}
