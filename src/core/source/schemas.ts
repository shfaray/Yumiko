import { z } from 'zod'

/**
 * Схемы сырых ответов api.yani.tv. Проверяются на каждом ответе: несовпадение —
 * `source_changed`, а не пустой каталог (docs/spec/mvp.md §11).
 */

const posterSchema = z.object({
  small: z.string(),
  medium: z.string(),
  big: z.string(),
  huge: z.string(),
  fullsize: z.string()
})

const ratingSchema = z.object({
  average: z.number().default(0),
  counters: z.number().int().default(0),
  kp_rating: z.number().default(0),
  imdb_rating: z.number().default(0),
  shikimori_rating: z.number().default(0),
  myanimelist_rating: z.number().default(0)
})

const animeTypeSchema = z.object({
  name: z.string(),
  value: z.number().int(),
  shortname: z.string(),
  alias: z.string()
})

const animeStatusSchema = z.object({
  value: z.number().int(),
  title: z.string(),
  alias: z.string()
})

const animeGenreSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  alias: z.string().optional().default('')
})

const episodesSchema = z.object({
  count: z.number().int().default(0),
  aired: z.number().int().default(0),
  next_date: z.number().int().default(0),
  prev_date: z.number().int().default(0)
})

const animeItemSchema = z.object({
  anime_id: z.number().int(),
  anime_url: z.string(),
  title: z.string(),
  description: z.string().optional().default(''),
  year: z.number().int().optional().default(0),
  type: animeTypeSchema,
  anime_status: animeStatusSchema,
  rating: ratingSchema,
  poster: posterSchema,
  genres: z.array(animeGenreSchema).optional().default([]),
  episodes: episodesSchema.optional(),
  views: z.number().int().optional().default(0)
})

const feedItemSchema = z.object({
  anime_id: z.number().int(),
  anime_url: z.string(),
  title: z.string(),
  description: z.string().optional().default(''),
  poster: posterSchema,
  rating: ratingSchema.optional()
})

const feedEpisodeSchema = z.object({
  anime_id: z.number().int(),
  anime_url: z.string(),
  title: z.string(),
  description: z.string().optional().default(''),
  poster: posterSchema,
  video_id: z.number().int(),
  ep_title: z.union([z.string(), z.number()]).transform(String),
  dub_title: z.string().default(''),
  player_title: z.string().default(''),
  date: z.number().int().default(0)
})

const scheduleItemSchema = z.object({
  anime_id: z.number().int(),
  anime_url: z.string(),
  title: z.string(),
  description: z.string().optional().default(''),
  poster: posterSchema,
  episodes: episodesSchema
})

export const feedResponseSchema = z.object({
  response: z.object({
    top_carousel: z.object({ items: z.array(feedItemSchema) }),
    new: z.array(feedItemSchema),
    new_videos: z.array(feedEpisodeSchema),
    schedule: z.array(scheduleItemSchema)
  })
})

export const animeListResponseSchema = z.object({
  response: z.array(animeItemSchema)
})

const viewingOrderSchema = z.object({
  anime_id: z.number().int(),
  anime_url: z.string().optional().default(''),
  title: z.string(),
  year: z.number().int().optional().default(0),
  poster: posterSchema,
  data: z.object({
    index: z.number().int().default(0),
    text: z.string().default('')
  })
})

export const titleResponseSchema = z.object({
  response: animeItemSchema.extend({
    duration: z.number().int().optional().default(0),
    season: z.number().int().optional().default(0),
    min_age: z.object({ title: z.string().optional().default('') }).optional(),
    other_titles: z.array(z.string()).optional().default([]),
    translates: z.array(z.object({ title: z.string() })).optional().default([]),
    studios: z.array(z.object({ title: z.string() })).optional().default([]),
    viewing_order: z.array(viewingOrderSchema).optional().default([])
  })
})

const skipSchema = z.object({
  time: z.number(),
  length: z.number()
})

const videoSchema = z.object({
  video_id: z.number().int(),
  number: z.union([z.string(), z.number()]).transform(String),
  iframe_url: z.string(),
  duration: z.number().int().optional().default(0),
  data: z.object({
    player: z.string(),
    dubbing: z.string(),
    player_id: z.number().int()
  }),
  skips: z
    .object({
      opening: skipSchema.nullable().optional().default(null),
      ending: skipSchema.nullable().optional().default(null)
    })
    .optional()
})

export const videosResponseSchema = z.object({
  response: z.array(videoSchema)
})

export const genresResponseSchema = z.object({
  response: z.object({
    genres: z.array(
      z.object({
        title: z.string(),
        href: z.string(),
        value: z.number().int(),
        group_id: z.number().int().optional().default(0)
      })
    ),
    groups: z.array(z.object({ title: z.string(), id: z.number().int() }))
  })
})

export const typesResponseSchema = z.object({
  response: z.array(
    z.object({
      count: z.number().int(),
      type: z.object({
        name: z.string(),
        value: z.number().int(),
        shortname: z.string(),
        alias: z.string()
      })
    })
  )
})

export const apiErrorSchema = z.object({
  error: z.string().optional(),
  error_code: z.number().optional(),
  error_name: z.string().optional()
})
