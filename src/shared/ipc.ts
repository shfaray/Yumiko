import { z } from 'zod'
import { IPC_CHANNELS } from './channels'
import {
  cacheUpdatedEventSchema,
  cachedSchema,
  catalogPageSchema,
  catalogQuerySchema,
  genresDataSchema,
  homeDataSchema,
  titleDetailsSchema,
  titleEpisodesSchema,
  type Cached,
  type CacheUpdatedEvent,
  type CatalogPage,
  type GenresData,
  type HomeData,
  type TitleDetails,
  type TitleEpisodes
} from './domain'
import type { AppError } from './errors'
import { settingsPatchSchema, settingsSchema } from './settings'

/** Версия контракта IPC. Ломающее изменение — новая версия и запись в ADR. */
export const IPC_SCHEMA_VERSION = 1

const titleArgs = z.tuple([z.object({ id: z.number().int().positive() })])

/**
 * Контракт IPC: аргументы и результат каждой доменной команды.
 * Каналы — доменные команды, не CRUD (docs/spec/architecture.md).
 */
export const ipcContract = {
  [IPC_CHANNELS.settingsGet]: {
    args: z.tuple([]),
    result: settingsSchema
  },
  [IPC_CHANNELS.settingsSet]: {
    args: z.tuple([settingsPatchSchema]),
    result: settingsSchema
  },
  [IPC_CHANNELS.catalogHome]: {
    args: z.tuple([]),
    result: cachedSchema(homeDataSchema)
  },
  [IPC_CHANNELS.catalogSearch]: {
    args: z.tuple([catalogQuerySchema]),
    result: catalogPageSchema
  },
  [IPC_CHANNELS.catalogGenres]: {
    args: z.tuple([]),
    result: genresDataSchema
  },
  [IPC_CHANNELS.titleGet]: {
    args: titleArgs,
    result: cachedSchema(titleDetailsSchema)
  },
  [IPC_CHANNELS.titleEpisodes]: {
    args: titleArgs,
    result: cachedSchema(titleEpisodesSchema)
  }
} as const

export type IpcContract = typeof ipcContract
export type IpcChannel = keyof IpcContract
export type IpcArgs<C extends IpcChannel> = z.output<IpcContract[C]['args']>
export type IpcData<C extends IpcChannel> = z.output<IpcContract[C]['result']>

export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: AppError }

export type CachedResult<T> = IpcResult<Cached<T>>

/** Типизированный клиент, который preload выставляет в window.yumiko. */
export interface YumikoApi {
  settings: {
    get: () => Promise<IpcResult<z.output<typeof settingsSchema>>>
    set: (patch: z.input<typeof settingsPatchSchema>) => Promise<IpcResult<z.output<typeof settingsSchema>>>
  }
  catalog: {
    home: () => Promise<CachedResult<HomeData>>
    search: (query: z.input<typeof catalogQuerySchema>) => Promise<IpcResult<CatalogPage>>
    genres: () => Promise<IpcResult<GenresData>>
  }
  title: {
    get: (id: number) => Promise<CachedResult<TitleDetails>>
    episodes: (id: number) => Promise<CachedResult<TitleEpisodes>>
  }
  events: {
    onCacheUpdated: (listener: (event: CacheUpdatedEvent) => void) => () => void
  }
}

export { cacheUpdatedEventSchema }
