import { z } from 'zod'
import { IPC_CHANNELS } from './channels'
import {
  cacheUpdatedEventSchema,
  cachedSchema,
  catalogPageSchema,
  catalogQuerySchema,
  continueEntrySchema,
  dubQualityArgsSchema,
  dubQualityProbeSchema,
  genresDataSchema,
  historyEntrySchema,
  homeDataSchema,
  libraryEntrySchema,
  libraryStatusSchema,
  progressEntrySchema,
  progressSaveArgsSchema,
  resolvedStreamSchema,
  streamResolveArgsSchema,
  titleDetailsSchema,
  titleEpisodesSchema,
  type Cached,
  type CacheUpdatedEvent,
  type CatalogPage,
  type ContinueEntry,
  type DubQualityArgs,
  type DubQualityProbe,
  type GenresData,
  type HistoryEntry,
  type HomeData,
  type LibraryEntry,
  type LibraryStatus,
  type ProgressEntry,
  type ProgressSaveArgs,
  type ResolvedStream,
  type StreamResolveArgs,
  type TitleDetails,
  type TitleEpisodes
} from './domain'
import type { AppError } from './errors'
import { settingsPatchSchema, settingsSchema } from './settings'
import { downloadActionSchema, downloadArgsSchema, downloadEntrySchema, downloadIdSchema, downloadListSchema,
  downloadOptionsSchema, downloadTargetSchema, type DownloadAction, type DownloadArgs, type DownloadEntry,
  type DownloadList, type DownloadOptions, type DownloadTarget } from './downloads'

/** Версия контракта IPC. Ломающее изменение — новая версия и запись в ADR. */
export const IPC_SCHEMA_VERSION = 1

const titleArgs = z.tuple([z.object({ id: z.number().int().positive() })])
const episodeArgs = z.tuple([z.object({ titleId: z.number().int().positive(), episodeNumber: z.number().positive() })])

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
  },
  [IPC_CHANNELS.progressSave]: {
    args: z.tuple([progressSaveArgsSchema]),
    result: progressEntrySchema
  },
  [IPC_CHANNELS.progressGet]: {
    args: episodeArgs,
    result: progressEntrySchema.nullable()
  },
  [IPC_CHANNELS.progressContinue]: {
    args: z.tuple([]),
    result: z.array(continueEntrySchema)
  },
  [IPC_CHANNELS.libraryList]: {
    args: z.tuple([z.object({ status: libraryStatusSchema.optional() }).strict()]),
    result: z.array(libraryEntrySchema)
  },
  [IPC_CHANNELS.librarySetStatus]: {
    args: z.tuple([
      z.object({
        titleId: z.number().int().positive(),
        status: libraryStatusSchema.nullable()
      })
    ]),
    result: libraryEntrySchema.nullable()
  },
  [IPC_CHANNELS.historyList]: {
    args: z.tuple([]),
    result: z.array(historyEntrySchema)
  },
  [IPC_CHANNELS.historyRemove]: {
    args: episodeArgs,
    result: z.boolean()
  },
  [IPC_CHANNELS.streamResolve]: {
    args: z.tuple([streamResolveArgsSchema]),
    result: resolvedStreamSchema
  },
  [IPC_CHANNELS.streamDubQuality]: {
    args: z.tuple([dubQualityArgsSchema]),
    result: dubQualityProbeSchema
  },
  [IPC_CHANNELS.streamClose]: {
    args: z.tuple([]),
    result: z.boolean()
  },
  [IPC_CHANNELS.streamFinishPreparation]: {
    args: z.tuple([z.uuid(), z.boolean()]),
    result: z.boolean()
  },
  [IPC_CHANNELS.downloadsList]: { args: z.tuple([]), result: downloadListSchema },
  [IPC_CHANNELS.downloadsOptions]: { args: z.tuple([downloadTargetSchema]), result: downloadOptionsSchema },
  [IPC_CHANNELS.downloadsEnqueue]: { args: z.tuple([downloadArgsSchema]), result: downloadEntrySchema },
  [IPC_CHANNELS.downloadsAction]: { args: z.tuple([downloadIdSchema, downloadActionSchema]), result: z.boolean() }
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
  progress: {
    save: (args: ProgressSaveArgs) => Promise<IpcResult<ProgressEntry>>
    get: (titleId: number, episodeNumber: number) => Promise<IpcResult<ProgressEntry | null>>
    continueWatching: () => Promise<IpcResult<ContinueEntry[]>>
  }
  library: {
    list: (status?: LibraryStatus) => Promise<IpcResult<LibraryEntry[]>>
    setStatus: (titleId: number, status: LibraryStatus | null) => Promise<IpcResult<LibraryEntry | null>>
  }
  history: {
    list: () => Promise<IpcResult<HistoryEntry[]>>
    remove: (titleId: number, episodeNumber: number) => Promise<IpcResult<boolean>>
  }
  stream: {
    resolve: (args: StreamResolveArgs) => Promise<IpcResult<ResolvedStream>>
    dubQuality: (args: DubQualityArgs) => Promise<IpcResult<DubQualityProbe>>
    close: () => Promise<IpcResult<boolean>>
    finishPreparation: (id: string, activate: boolean) => Promise<IpcResult<boolean>>
  }
  events: {
    onCacheUpdated: (listener: (event: CacheUpdatedEvent) => void) => () => void
    onDownloadsChanged: (listener: () => void) => () => void
  }
  downloads: {
    list: () => Promise<IpcResult<DownloadList>>
    options: (target: DownloadTarget) => Promise<IpcResult<DownloadOptions>>
    enqueue: (args: DownloadArgs) => Promise<IpcResult<DownloadEntry>>
    action: (id: string, action: DownloadAction) => Promise<IpcResult<boolean>>
  }
}

export { cacheUpdatedEventSchema }
