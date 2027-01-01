import { z } from 'zod'
import { appErrorCodeSchema } from './errors'

/** Доменные типы, которые main отдаёт рендереру. Термины — по GLOSSARY.md. */

export const posterSchema = z.object({
  small: z.string(),
  medium: z.string(),
  big: z.string(),
  huge: z.string(),
  fullsize: z.string()
})

export type Poster = z.infer<typeof posterSchema>

export const titleSummarySchema = z.object({
  id: z.number().int(),
  url: z.string(),
  title: z.string(),
  description: z.string().default(''),
  year: z.number().int().nullable(),
  type: z.string().nullable(),
  typeLabel: z.string().nullable(),
  status: z.string().nullable(),
  statusLabel: z.string().nullable(),
  rating: z.number().nullable(),
  episodes: z.number().int().nullable(),
  poster: posterSchema
})

export type TitleSummary = z.infer<typeof titleSummarySchema>

export const homeEpisodeSchema = z.object({
  videoId: z.number().int(),
  title: titleSummarySchema,
  episodeTitle: z.string(),
  dub: z.string(),
  player: z.string(),
  date: z.number().int()
})

export const ongoingTitleSchema = z.object({
  title: titleSummarySchema,
  aired: z.number().int(),
  count: z.number().int(),
  nextDate: z.number().int()
})

export const homeDataSchema = z.object({
  hero: z.array(titleSummarySchema),
  newTitles: z.array(titleSummarySchema),
  newEpisodes: z.array(homeEpisodeSchema),
  ongoing: z.array(ongoingTitleSchema)
})

export type HomeData = z.infer<typeof homeDataSchema>

export const catalogQuerySchema = z
  .object({
    q: z.string().trim().min(2).max(100).optional(),
    genres: z.array(z.number().int()).max(20).optional(),
    types: z.array(z.string()).max(10).optional(),
    status: z.array(z.enum(['released', 'ongoing', 'announcement'])).max(3).optional(),
    fromYear: z.number().int().min(1900).max(2100).optional(),
    toYear: z.number().int().min(1900).max(2100).optional(),
    sort: z.enum(['top', 'rating', 'year', 'views', 'title']).optional(),
    offset: z.number().int().min(0).default(0),
    limit: z.number().int().min(1).max(100).default(30)
  })
  .strict()

export type CatalogQuery = z.infer<typeof catalogQuerySchema>

export const catalogPageSchema = z.object({
  items: z.array(titleSummarySchema),
  offset: z.number().int(),
  limit: z.number().int(),
  hasMore: z.boolean()
})

export type CatalogPage = z.infer<typeof catalogPageSchema>

export const genreSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  href: z.string()
})

export const genreGroupSchema = z.object({
  id: z.number().int(),
  title: z.string()
})

export const catalogTypeSchema = z.object({
  alias: z.string(),
  name: z.string(),
  shortname: z.string(),
  value: z.number().int(),
  count: z.number().int()
})

export const genresDataSchema = z.object({
  genres: z.array(genreSchema),
  groups: z.array(genreGroupSchema),
  types: z.array(catalogTypeSchema)
})

export type GenresData = z.infer<typeof genresDataSchema>

export const ratingSchema = z.object({
  average: z.number().nullable(),
  counters: z.number().int(),
  kp: z.number().nullable(),
  imdb: z.number().nullable(),
  shikimori: z.number().nullable(),
  myanimelist: z.number().nullable()
})

export const viewingOrderItemSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  year: z.number().int().nullable(),
  poster: posterSchema,
  index: z.number().int(),
  relation: z.string()
})

export const titleDetailsSchema = z.object({
  id: z.number().int(),
  url: z.string(),
  title: z.string(),
  otherTitles: z.array(z.string()),
  description: z.string(),
  year: z.number().int().nullable(),
  type: z.string().nullable(),
  typeLabel: z.string().nullable(),
  status: z.string().nullable(),
  statusLabel: z.string().nullable(),
  season: z.number().int().nullable(),
  minAge: z.string().nullable(),
  durationSeconds: z.number().int(),
  views: z.number().int(),
  episodes: z.object({
    count: z.number().int(),
    aired: z.number().int(),
    nextDate: z.number().int()
  }),
  rating: ratingSchema,
  poster: posterSchema,
  genres: z.array(genreSchema),
  studios: z.array(z.string()),
  translates: z.array(z.string()),
  viewingOrder: z.array(viewingOrderItemSchema)
})

export type TitleDetails = z.infer<typeof titleDetailsSchema>

export const skipMarkSchema = z.object({
  time: z.number(),
  length: z.number()
})

export const episodeRefSchema = z.object({
  number: z.string(),
  videoId: z.number().int(),
  duration: z.number().int(),
  opening: skipMarkSchema.nullable(),
  ending: skipMarkSchema.nullable(),
  iframeUrl: z.string()
})

export type EpisodeRef = z.infer<typeof episodeRefSchema>

export const playerGroupSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  episodes: z.array(episodeRefSchema)
})

export const dubGroupSchema = z.object({
  name: z.string(),
  players: z.array(playerGroupSchema)
})

export const titleEpisodesSchema = z.object({
  dubs: z.array(dubGroupSchema)
})

export type TitleEpisodes = z.infer<typeof titleEpisodesSchema>

export const cachedSchema = <T extends z.ZodType>(data: T) =>
  z.object({
    data,
    stale: z.boolean(),
    fetchedAt: z.number().int(),
    offline: z.boolean()
  })

export interface Cached<T> {
  data: T
  stale: boolean
  fetchedAt: number
  offline: boolean
}

export const cacheUpdatedEventSchema = z.object({
  key: z.string()
})

export type CacheUpdatedEvent = z.infer<typeof cacheUpdatedEventSchema>

/** Завершённость эпизода — доля длительности, после которой он считается просмотренным. */
export const COMPLETION_THRESHOLD = 0.85

export const libraryStatusSchema = z.enum(['watching', 'planned', 'completed', 'on_hold', 'dropped'])

export type LibraryStatus = z.infer<typeof libraryStatusSchema>

export const LIBRARY_STATUSES = libraryStatusSchema.options

export const progressEntrySchema = z.object({
  titleId: z.number().int(),
  episodeNumber: z.number(),
  positionSeconds: z.number(),
  durationSeconds: z.number(),
  completed: z.boolean(),
  lastDub: z.string().nullable(),
  lastPlayerId: z.number().int().nullable(),
  updatedAt: z.number().int()
})

export type ProgressEntry = z.infer<typeof progressEntrySchema>

export const progressSaveArgsSchema = z
  .object({
    titleId: z.number().int().positive(),
    episodeNumber: z.number().positive(),
    positionSeconds: z.number().min(0),
    durationSeconds: z.number().min(0),
    dub: z.string().max(200).optional(),
    playerId: z.number().int().optional()
  })
  .strict()

export type ProgressSaveArgs = z.infer<typeof progressSaveArgsSchema>

export const libraryEntrySchema = z.object({
  titleId: z.number().int(),
  status: libraryStatusSchema,
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
  title: titleSummarySchema
})

export type LibraryEntry = z.infer<typeof libraryEntrySchema>

export const historyEntrySchema = z.object({
  titleId: z.number().int(),
  episodeNumber: z.number(),
  positionSeconds: z.number(),
  lastDub: z.string().nullable(),
  lastPlayerId: z.number().int().nullable(),
  watchedAt: z.number().int(),
  title: titleSummarySchema
})

export type HistoryEntry = z.infer<typeof historyEntrySchema>

export const continueEntrySchema = z.object({
  titleId: z.number().int(),
  episodeNumber: z.number(),
  positionSeconds: z.number(),
  durationSeconds: z.number(),
  updatedAt: z.number().int(),
  lastDub: z.string().nullable(),
  title: titleSummarySchema
})

export type ContinueEntry = z.infer<typeof continueEntrySchema>

/** Контракт `stream.resolve`: рендерер видит только непрозрачный loopback-URL. */
export const streamQualitySchema = z.object({
  id: z.string(),
  label: z.string(),
  height: z.number().int().nullable(),
  bandwidth: z.number().int().nullable(),
  declared: z.boolean()
})

export const streamAudioSchema = z.object({
  id: z.string(),
  label: z.string(),
  language: z.string().nullable(),
  default: z.boolean(),
  kind: z.enum(['muxed', 'track'])
})

export const streamSubtitleSchema = z.object({
  id: z.string(),
  label: z.string(),
  language: z.string().nullable(),
  kind: z.enum(['subtitles', 'captions']),
  url: z.string()
})

export const streamTriedSchema = z.object({
  playerId: z.number().int(),
  player: z.string(),
  reason: z.string()
})

export const resolvedStreamSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    id: z.string(),
    playerId: z.number().int(),
    player: z.string(),
    kind: z.enum(['hls', 'mp4']),
    url: z.string(),
    urlKind: z.enum(['master', 'media']),
    qualities: z.array(streamQualitySchema),
    audio: z.array(streamAudioSchema),
    subtitles: z.array(streamSubtitleSchema),
    expiresAt: z.number().int().nullable(),
    resolvedAt: z.number().int(),
    durationHint: z.number().int().nullable(),
    dub: z.string()
  }),
  z.object({
    ok: z.literal(false),
    reason: appErrorCodeSchema,
    tried: z.array(streamTriedSchema)
  })
])

export type StreamQuality = z.infer<typeof streamQualitySchema>
export type StreamAudio = z.infer<typeof streamAudioSchema>
export type StreamSubtitle = z.infer<typeof streamSubtitleSchema>
export type ResolvedStream = z.infer<typeof resolvedStreamSchema>

export const streamResolveArgsSchema = z
  .object({
    titleId: z.number().int().positive(),
    episodeNumber: z.number().positive(),
    dub: z.string().max(200).optional(),
    playerId: z.number().int().positive().optional(),
    downloadId: z.uuid().optional(),
    preparationId: z.uuid().optional()
  })
  .strict()

export type StreamResolveArgs = z.infer<typeof streamResolveArgsSchema>

export const dubQualityArgsSchema = streamResolveArgsSchema.pick({ titleId: true, episodeNumber: true }).extend({
  dub: z.string().min(1).max(200),
  cachedOnly: z.boolean().optional()
})

export const dubQualitySchema = streamQualitySchema.pick({ height: true, declared: true }).extend({
  height: z.number().int().positive()
})

export const dubQualityProbeSchema = z.union([
  z.object({ status: z.literal('found'), quality: dubQualitySchema }),
  z.object({ status: z.enum(['unavailable', 'busy', 'offline']) })
])

export type DubQualityArgs = z.infer<typeof dubQualityArgsSchema>
export type DubQuality = z.infer<typeof dubQualitySchema>
export type DubQualityProbe = z.infer<typeof dubQualityProbeSchema>

