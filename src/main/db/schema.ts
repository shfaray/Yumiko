import { integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core'

/**
 * Служебные пары ключ-значение. Нужны этапу 1 как первая миграция и место
 * для отметок состояния БД; доменные таблицы появляются этапами 2–3.
 */
export const appMeta = sqliteTable('app_meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull()
})

/** Снимок тайтла из источника для библиотеки и истории (docs/spec/data-model.md). */
export const titles = sqliteTable('titles', {
  id: integer('id').primaryKey(),
  title: text('title').notNull(),
  titleEn: text('title_en'),
  titleOrig: text('title_orig'),
  year: integer('year'),
  type: text('type'),
  status: text('status'),
  description: text('description').notNull().default(''),
  episodesTotal: integer('episodes_total').notNull().default(0),
  posterSmall: text('poster_small').notNull(),
  posterMedium: text('poster_medium').notNull(),
  posterBig: text('poster_big').notNull(),
  posterHuge: text('poster_huge').notNull(),
  ratingsJson: text('ratings_json').notNull().default('{}'),
  genresJson: text('genres_json').notNull().default('[]'),
  updatedAt: integer('updated_at').notNull()
})

/** Кеш JSON-ответов API; политика — docs/spec/caching.md. */
export const cache = sqliteTable('cache', {
  key: text('key').primaryKey(),
  body: text('body').notNull(),
  fetchedAt: integer('fetched_at').notNull(),
  expiresAt: integer('expires_at').notNull()
})

/** Кеш постеров на диске с LRU-вытеснением. */
export const posterCache = sqliteTable('poster_cache', {
  url: text('url').primaryKey(),
  path: text('path').notNull(),
  bytes: integer('bytes').notNull(),
  width: integer('width').notNull().default(0),
  lastUsedAt: integer('last_used_at').notNull()
})

/** Позиция просмотра: ключ — тайтл и номер эпизода (ADR-0002). */
export const progress = sqliteTable(
  'progress',
  {
    titleId: integer('title_id').notNull(),
    episodeNumber: real('episode_number').notNull(),
    positionSeconds: real('position_seconds').notNull().default(0),
    durationSeconds: real('duration_seconds').notNull().default(0),
    completed: integer('completed', { mode: 'boolean' }).notNull().default(false),
    lastDub: text('last_dub'),
    lastPlayerId: integer('last_player_id'),
    updatedAt: integer('updated_at').notNull()
  },
  (table) => [primaryKey({ columns: [table.titleId, table.episodeNumber] })]
)

/** Запись библиотеки: ключ — тайтл, статус меняется вручную. */
export const libraryEntries = sqliteTable('library_entries', {
  titleId: integer('title_id').primaryKey(),
  status: text('status').notNull(),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull()
})

/** История просмотра: одна строка на эпизод, повторный просмотр обновляет её. */
export const watchHistory = sqliteTable(
  'watch_history',
  {
    titleId: integer('title_id').notNull(),
    episodeNumber: real('episode_number').notNull(),
    positionSeconds: real('position_seconds').notNull().default(0),
    watchedAt: integer('watched_at').notNull()
  },
  (table) => [primaryKey({ columns: [table.titleId, table.episodeNumber] })]
)
