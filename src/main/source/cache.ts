import { eq, lt } from 'drizzle-orm'
import type { YumikoDatabase } from '../db'
import { cache } from '../db/schema'

export interface CacheEntry {
  body: string
  fetchedAt: number
  expiresAt: number
}

export interface JsonCache {
  get: (key: string) => CacheEntry | null
  set: (key: string, body: string, ttlSeconds: number, fetchedAt: number) => void
  purgeExpired: (now: number) => void
  clear: () => void
}

export function createJsonCache(db: YumikoDatabase): JsonCache {
  return {
    get: (key) => {
      const row = db.select().from(cache).where(eq(cache.key, key)).get()
      return row ? { body: row.body, fetchedAt: row.fetchedAt, expiresAt: row.expiresAt } : null
    },
    set: (key, body, ttlSeconds, fetchedAt) => {
      const expiresAt = fetchedAt + ttlSeconds
      db.insert(cache)
        .values({ key, body, fetchedAt, expiresAt })
        .onConflictDoUpdate({ target: cache.key, set: { body, fetchedAt, expiresAt } })
        .run()
    },
    purgeExpired: (now) => {
      db.delete(cache).where(lt(cache.expiresAt, now)).run()
    },
    clear: () => {
      db.delete(cache).run()
    }
  }
}

export const CACHE_TTL = {
  home: 10 * 60,
  title: 24 * 60 * 60,
  episodes: 60 * 60
} as const
