import type { z } from 'zod'
import type {
  CatalogPage,
  GenresData,
  HomeData,
  Poster,
  TitleDetails,
  TitleEpisodes,
  TitleSummary
} from '../../shared/domain'
import { SourceChangedError } from './errors'
import {
  animeListResponseSchema,
  feedResponseSchema,
  genresResponseSchema,
  titleResponseSchema,
  typesResponseSchema,
  videosResponseSchema
} from './schemas'

/**
 * Чистые мапперы ответов api.yani.tv в домен. Никакого I/O: сырой JSON
 * приходит аргументом, ошибка формы — `SourceChangedError`.
 */

type RawPoster = {
  small: string
  medium: string
  big: string
  huge: string
  fullsize: string
}

type RawRating = {
  average: number
  counters: number
  kp_rating: number
  imdb_rating: number
  shikimori_rating: number
  myanimelist_rating: number
}

const PLAYER_ORDER = [4, 3, 2, 1, 12]

function parse<S extends z.ZodType>(schema: S, raw: unknown): z.output<S> {
  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    throw new SourceChangedError(parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; '))
  }
  return parsed.data
}

function normalizeUrl(url: string): string {
  if (url.startsWith('//')) {
    return `https:${url}`
  }
  return url.replace(/^http:/, 'https:')
}

function mapPoster(raw: RawPoster): Poster {
  return {
    small: normalizeUrl(raw.small),
    medium: normalizeUrl(raw.medium),
    big: normalizeUrl(raw.big),
    huge: normalizeUrl(raw.huge),
    fullsize: normalizeUrl(raw.fullsize)
  }
}

function mapRating(raw: RawRating | undefined): number | null {
  if (!raw || raw.average <= 0) {
    return null
  }
  return Math.round(raw.average * 10) / 10
}

function mapYear(year: number): number | null {
  return year > 0 ? year : null
}

function mapFeedItem(raw: {
  anime_id: number
  anime_url: string
  title: string
  description?: string
  poster: RawPoster
  rating?: RawRating
  year?: number
  type?: { shortname: string; alias: string }
  anime_status?: { title: string; alias: string }
  episodes?: { count: number }
}): TitleSummary {
  return {
    id: raw.anime_id,
    url: raw.anime_url,
    title: raw.title,
    description: raw.description ?? '',
    year: mapYear(raw.year ?? 0),
    type: raw.type?.alias ?? null,
    typeLabel: raw.type?.shortname ?? null,
    status: raw.anime_status?.alias ?? null,
    statusLabel: raw.anime_status?.title ?? null,
    rating: mapRating(raw.rating),
    episodes: raw.episodes?.count ?? null,
    poster: mapPoster(raw.poster)
  }
}

export function parseHome(raw: unknown): HomeData {
  const body = parse(feedResponseSchema, raw).response

  return {
    hero: body.top_carousel.items.map((item) => mapFeedItem(item)),
    newTitles: body.new.map((item) => mapFeedItem(item)),
    newEpisodes: body.new_videos.map((item) => ({
      videoId: item.video_id,
      title: mapFeedItem(item),
      episodeTitle: item.ep_title,
      dub: item.dub_title,
      player: item.player_title,
      date: item.date
    })),
    ongoing: body.schedule.map((item) => ({
      title: mapFeedItem(item),
      aired: item.episodes.aired,
      count: item.episodes.count,
      nextDate: item.episodes.next_date
    }))
  }
}

export function parseAnimeList(raw: unknown): TitleSummary[] {
  return parse(animeListResponseSchema, raw).response.map((item) => mapFeedItem(item))
}

export function parseCatalogPage(raw: unknown, offset: number, limit: number): CatalogPage {
  const items = parseAnimeList(raw)
  return {
    items,
    offset,
    limit,
    hasMore: items.length === limit
  }
}

export function parseTitle(raw: unknown): TitleDetails {
  const body = parse(titleResponseSchema, raw).response

  return {
    id: body.anime_id,
    url: body.anime_url,
    title: body.title,
    otherTitles: body.other_titles,
    description: body.description,
    year: mapYear(body.year),
    type: body.type.alias,
    typeLabel: body.type.shortname,
    status: body.anime_status.alias,
    statusLabel: body.anime_status.title,
    season: body.season > 0 ? body.season : null,
    minAge: body.min_age?.title || null,
    durationSeconds: body.duration,
    views: body.views,
    episodes: {
      count: body.episodes?.count ?? 0,
      aired: body.episodes?.aired ?? 0,
      nextDate: body.episodes?.next_date ?? 0
    },
    rating: {
      average: body.rating.average > 0 ? Math.round(body.rating.average * 10) / 10 : null,
      counters: body.rating.counters,
      kp: body.rating.kp_rating > 0 ? body.rating.kp_rating : null,
      imdb: body.rating.imdb_rating > 0 ? body.rating.imdb_rating : null,
      shikimori: body.rating.shikimori_rating > 0 ? body.rating.shikimori_rating : null,
      myanimelist: body.rating.myanimelist_rating > 0 ? body.rating.myanimelist_rating : null
    },
    poster: mapPoster(body.poster),
    genres: body.genres.map((genre) => ({ id: genre.id, title: genre.title, href: genre.alias || String(genre.id) })),
    studios: body.studios.map((studio) => studio.title),
    translates: body.translates.map((translate) => translate.title),
    viewingOrder: [...body.viewing_order]
      .sort((left, right) => left.data.index - right.data.index)
      .map((item) => ({
        id: item.anime_id,
        title: item.title,
        year: mapYear(item.year),
        poster: mapPoster(item.poster),
        index: item.data.index,
        relation: item.data.text
      }))
  }
}

export function parseVideos(raw: unknown): TitleEpisodes {
  const videos = parse(videosResponseSchema, raw).response

  const byDub = new Map<string, Map<number, TitleEpisodes['dubs'][number]['players'][number]>>()

  for (const video of videos) {
    const dubName = video.data.dubbing || 'Без озвучки'
    if (!byDub.has(dubName)) {
      byDub.set(dubName, new Map())
    }
    const players = byDub.get(dubName) as Map<number, TitleEpisodes['dubs'][number]['players'][number]>
    const playerId = video.data.player_id
    if (!players.has(playerId)) {
      players.set(playerId, { id: playerId, name: video.data.player, episodes: [] })
    }
    ;(players.get(playerId) as TitleEpisodes['dubs'][number]['players'][number]).episodes.push({
      number: video.number,
      videoId: video.video_id,
      duration: video.duration,
      opening: video.skips?.opening ?? null,
      ending: video.skips?.ending ?? null,
      iframeUrl: normalizeUrl(video.iframe_url)
    })
  }

  const dubs = [...byDub.entries()]
    .sort(([left], [right]) => left.localeCompare(right, 'ru'))
    .map(([name, players]) => ({
      name,
      players: [...players.values()]
        .sort((left, right) => {
          const leftIndex = PLAYER_ORDER.indexOf(left.id)
          const rightIndex = PLAYER_ORDER.indexOf(right.id)
          return (leftIndex === -1 ? 99 : leftIndex) - (rightIndex === -1 ? 99 : rightIndex)
        })
        .map((player) => ({
          ...player,
          episodes: [...player.episodes].sort((left, right) => Number(left.number) - Number(right.number))
        }))
    }))

  return { dubs }
}

export function parseGenres(raw: unknown, typesRaw: unknown): GenresData {
  const genresBody = parse(genresResponseSchema, raw).response
  const types = parse(typesResponseSchema, typesRaw).response

  return {
    genres: genresBody.genres.map((genre) => ({ id: genre.value, title: genre.title, href: genre.href })),
    groups: genresBody.groups,
    types: types.map((entry) => ({
      alias: entry.type.alias,
      name: entry.type.name,
      shortname: entry.type.shortname,
      value: entry.type.value,
      count: entry.count
    }))
  }
}
