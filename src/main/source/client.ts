import type { Cached, CatalogPage, CatalogQuery, GenresData, HomeData, TitleDetails, TitleEpisodes } from '../../shared/domain'
import { parseCatalogPage, parseGenres, parseHome, parseTitle, parseVideos } from '../../core/source/map'
import { SourceChangedError } from '../../core/source/errors'
import { AppFailure } from '../errors'
import { CACHE_TTL, type JsonCache } from './cache'
import type { SourceParams } from './http'

export type FetchJson = (path: string, params?: SourceParams) => Promise<unknown>

export interface SourceClientDeps {
  cache: JsonCache
  fetchJson: FetchJson
  now?: () => number
  onUpdated?: (key: string) => void
  saveTitle?: (title: TitleDetails) => void
}

export interface SourceClient {
  home: () => Promise<Cached<HomeData>>
  title: (id: number) => Promise<Cached<TitleDetails>>
  episodes: (id: number) => Promise<Cached<TitleEpisodes>>
  search: (query: CatalogQuery) => Promise<CatalogPage>
  genres: () => Promise<GenresData>
}

const nowSeconds = (): number => Math.floor(Date.now() / 1000)

/** Адаптер YummyAnime: сеть, кеш и stale-while-revalidate живут здесь. */
export function createSourceClient({ cache, fetchJson, now = nowSeconds, onUpdated, saveTitle }: SourceClientDeps): SourceClient {
  const inFlight = new Map<string, Promise<unknown>>()
  const offlineKeys = new Set<string>()

  function revalidate(key: string, ttl: number, loader: () => Promise<unknown>): void {
    if (inFlight.has(key)) {
      return
    }
    const promise = loader()
      .then((raw) => {
        cache.set(key, JSON.stringify(raw), ttl, now())
        offlineKeys.delete(key)
        onUpdated?.(key)
      })
      .catch((error: unknown) => {
        if (error instanceof AppFailure && error.code === 'offline') {
          offlineKeys.add(key)
        }
      })
      .finally(() => {
        inFlight.delete(key)
      })
    inFlight.set(key, promise)
  }

  async function loadFresh(key: string, ttl: number, loader: () => Promise<unknown>): Promise<unknown> {
    const existing = inFlight.get(key)
    if (existing) {
      return existing
    }
    const promise = loader()
      .then((raw) => {
        cache.set(key, JSON.stringify(raw), ttl, now())
        offlineKeys.delete(key)
        return raw
      })
      .finally(() => {
        inFlight.delete(key)
      })
    inFlight.set(key, promise)
    return promise
  }

  async function loadCached<T>(key: string, ttl: number, loader: () => Promise<unknown>, parse: (raw: unknown) => T): Promise<Cached<T>> {
    const entry = cache.get(key)
    if (entry) {
      try {
        const data = parse(JSON.parse(entry.body))
        const stale = now() >= entry.expiresAt
        if (stale) {
          revalidate(key, ttl, loader)
        }
        return { data, stale, fetchedAt: entry.fetchedAt, offline: offlineKeys.has(key) }
      } catch {
        // Битый или устаревший по форме кеш игнорируем и идём в сеть.
      }
    }

    let raw: unknown
    try {
      raw = await loadFresh(key, ttl, loader)
    } catch (error) {
      if (error instanceof AppFailure && error.code === 'offline') {
        offlineKeys.add(key)
      }
      throw error
    }

    return { data: parse(raw), stale: false, fetchedAt: now(), offline: false }
  }

  function parseOrFail<T>(parse: () => T): T {
    try {
      return parse()
    } catch (error) {
      if (error instanceof SourceChangedError) {
        throw new AppFailure('source_changed', 'Источник изменил формат ответа')
      }
      throw error
    }
  }

  return {
    home: () =>
      loadCached('feed', CACHE_TTL.home, () => fetchJson('/feed'), (raw) => parseOrFail(() => parseHome(raw))),

    title: async (id) => {
      const result = await loadCached(`title:${id}`, CACHE_TTL.title, () => fetchJson(`/anime/${id}`), (raw) =>
        parseOrFail(() => parseTitle(raw))
      )
      saveTitle?.(result.data)
      return result
    },

    episodes: (id) =>
      loadCached(`videos:${id}`, CACHE_TTL.episodes, () => fetchJson(`/anime/${id}/videos`), (raw) =>
        parseOrFail(() => parseVideos(raw))
      ),

    search: async (query) => {
      const params: SourceParams = {
        q: query.q,
        genres: query.genres,
        types: query.types,
        status: query.status,
        from_year: query.fromYear,
        to_year: query.toYear,
        sort: query.sort,
        sort_forward: query.sort === undefined || query.sort === 'top' || query.sort === 'title' ? true : false,
        min_rating_counters: query.sort === 'rating' ? 100 : undefined,
        limit: query.limit,
        offset: query.offset
      }
      const raw = await fetchJson('/anime', params)
      return parseOrFail(() => parseCatalogPage(raw, query.offset, query.limit))
    },

    genres: async () => {
      const [genresRaw, typesRaw] = await Promise.all([fetchJson('/anime/genres'), fetchJson('/anime/counts/types')])
      return parseOrFail(() => parseGenres(genresRaw, typesRaw))
    }
  }
}
