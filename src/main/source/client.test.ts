import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { AppFailure } from '../errors'
import { createSourceClient } from './client'
import type { JsonCache, CacheEntry } from './cache'

const FEED = JSON.parse(readFileSync(join(import.meta.dirname, '../../core/source/fixtures/feed.json'), 'utf8')) as unknown

function memoryCache(): JsonCache {
  const entries = new Map<string, CacheEntry>()
  return {
    get: (key) => entries.get(key) ?? null,
    set: (key, body, ttl, fetchedAt) => {
      entries.set(key, { body, fetchedAt, expiresAt: fetchedAt + ttl })
    },
    purgeExpired: () => undefined,
    clear: () => entries.clear()
  }
}

describe('адаптер источника', () => {
  it('первый запрос идёт в сеть, второй — из кеша', async () => {
    const cache = memoryCache()
    const fetchJson = vi.fn(async () => FEED)
    const source = createSourceClient({ cache, fetchJson, now: () => 1000 })

    const first = await source.home()
    const second = await source.home()

    expect(first.stale).toBe(false)
    expect(second.stale).toBe(false)
    expect(fetchJson).toHaveBeenCalledTimes(1)
  })

  it('устаревший кеш отдаётся сразу и обновляется в фоне', async () => {
    let now = 1000
    const cache = memoryCache()
    const fetchJson = vi.fn(async () => FEED)
    const onUpdated = vi.fn()
    const source = createSourceClient({ cache, fetchJson, now: () => now, onUpdated })

    await source.home()
    now += 601
    const stale = await source.home()

    expect(stale.stale).toBe(true)
    await vi.waitFor(() => expect(onUpdated).toHaveBeenCalledWith('feed'))
    expect(fetchJson).toHaveBeenCalledTimes(2)
  })

  it('одновременные промахи схлопываются в один поход в сеть', async () => {
    const cache = memoryCache()
    let resolveFetch: (value: unknown) => void = () => undefined
    const fetchJson = vi.fn(
      () =>
        new Promise<unknown>((resolve) => {
          resolveFetch = resolve
        })
    )
    const source = createSourceClient({ cache, fetchJson, now: () => 1000 })

    const first = source.home()
    const second = source.home()
    resolveFetch(FEED)
    await Promise.all([first, second])

    expect(fetchJson).toHaveBeenCalledTimes(1)
  })

  it('изменение формы ответа — source_changed', async () => {
    const source = createSourceClient({ cache: memoryCache(), fetchJson: async () => ({ response: {} }), now: () => 1000 })

    await expect(source.home()).rejects.toMatchObject({ code: 'source_changed' })
  })

  it('без сети с кешем отдаёт данные и помечает offline', async () => {
    let now = 1000
    const cache = memoryCache()
    const fetchJson = vi
      .fn<() => Promise<unknown>>()
      .mockResolvedValueOnce(FEED)
      .mockRejectedValue(new AppFailure('offline', 'нет сети'))
    const source = createSourceClient({ cache, fetchJson, now: () => now })

    await source.home()
    now += 601
    await source.home()
    await vi.waitFor(() => expect(fetchJson).toHaveBeenCalledTimes(2))

    const afterFailure = await source.home()
    expect(afterFailure.offline).toBe(true)
    expect(afterFailure.data.newTitles.length).toBeGreaterThan(0)
  })

  it('без сети и без кеша — ошибка offline', async () => {
    const source = createSourceClient({
      cache: memoryCache(),
      fetchJson: async () => {
        throw new AppFailure('offline', 'нет сети')
      },
      now: () => 1000
    })

    await expect(source.home()).rejects.toMatchObject({ code: 'offline' })
  })
})
