import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron'
import type { z } from 'zod'
import { IPC_CHANNELS, IPC_EVENTS } from '../../shared/channels'
import { ipcContract, type IpcResult } from '../../shared/ipc'
import { AppFailure, toAppError } from '../errors'
import type { SettingsStore } from '../settings'
import type { SourceClient } from '../source/client'
import type { HistoryRepository } from '../db/history'
import type { LibraryRepository } from '../db/library'
import type { ProgressRepository } from '../db/progress'
import type { StreamService } from '../media/service'
import type { DownloadsService } from '../media/downloads'

export interface IpcDependencies {
  settings: SettingsStore
  source: SourceClient
  progress: ProgressRepository
  library: LibraryRepository
  history: HistoryRepository
  stream: StreamService
  downloads: Pick<DownloadsService, 'list' | 'options' | 'enqueue' | 'action' | 'playback'>
}

interface ArgsSchema<A extends readonly unknown[]> {
  safeParse: (
    input: unknown
  ) => { success: true; data: A } | { success: false; error: z.ZodError }
}

export function broadcastCacheUpdated(key: string): void {
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send(IPC_EVENTS.cacheUpdated, { key })
  }
}

/**
 * Регистрирует доменные команды. Аргументы валидируются zod до вызова
 * домена, невалидный аргумент — `bad_request`, а не падение main.
 */
export function registerIpcHandlers({ settings, source, progress, library, history, stream, downloads }: IpcDependencies): void {
  handle(IPC_CHANNELS.settingsGet, ipcContract[IPC_CHANNELS.settingsGet], () => settings.get())

  handle(IPC_CHANNELS.settingsSet, ipcContract[IPC_CHANNELS.settingsSet], (patch) => {
    try {
      return settings.set(patch)
    } catch {
      throw new AppFailure('bad_request', 'Некорректные настройки')
    }
  })

  handle(IPC_CHANNELS.catalogHome, ipcContract[IPC_CHANNELS.catalogHome], () => source.home())
  handle(IPC_CHANNELS.catalogSearch, ipcContract[IPC_CHANNELS.catalogSearch], (query) => source.search(query))
  handle(IPC_CHANNELS.catalogGenres, ipcContract[IPC_CHANNELS.catalogGenres], () => source.genres())
  handle(IPC_CHANNELS.titleGet, ipcContract[IPC_CHANNELS.titleGet], ({ id }) => source.title(id))
  handle(IPC_CHANNELS.titleEpisodes, ipcContract[IPC_CHANNELS.titleEpisodes], ({ id }) => source.episodes(id))

  handle(IPC_CHANNELS.progressSave, ipcContract[IPC_CHANNELS.progressSave], (args) => progress.save(args))
  handle(IPC_CHANNELS.progressGet, ipcContract[IPC_CHANNELS.progressGet], ({ titleId, episodeNumber }) =>
    progress.get(titleId, episodeNumber)
  )
  handle(IPC_CHANNELS.progressContinue, ipcContract[IPC_CHANNELS.progressContinue], () => progress.continueWatching())

  handle(IPC_CHANNELS.libraryList, ipcContract[IPC_CHANNELS.libraryList], ({ status }) => library.list(status))
  handle(IPC_CHANNELS.librarySetStatus, ipcContract[IPC_CHANNELS.librarySetStatus], ({ titleId, status }) =>
    library.setStatus(titleId, status)
  )

  handle(IPC_CHANNELS.historyList, ipcContract[IPC_CHANNELS.historyList], () => history.list())
  handle(IPC_CHANNELS.historyRemove, ipcContract[IPC_CHANNELS.historyRemove], ({ titleId, episodeNumber }) =>
    history.remove(titleId, episodeNumber)
  )

  handle(IPC_CHANNELS.streamResolve, ipcContract[IPC_CHANNELS.streamResolve], (args) => downloads.playback(args) ?? stream.resolve(args))
  handle(IPC_CHANNELS.streamDubQuality, ipcContract[IPC_CHANNELS.streamDubQuality], (args) => stream.dubQuality(args))
  handle(IPC_CHANNELS.streamClose, ipcContract[IPC_CHANNELS.streamClose], () => stream.close())
  handle(IPC_CHANNELS.streamFinishPreparation, ipcContract[IPC_CHANNELS.streamFinishPreparation], (id, activate) =>
    stream.finishPreparation(id, activate))
  handle(IPC_CHANNELS.downloadsList, ipcContract[IPC_CHANNELS.downloadsList], downloads.list)
  handle(IPC_CHANNELS.downloadsOptions, ipcContract[IPC_CHANNELS.downloadsOptions], downloads.options)
  handle(IPC_CHANNELS.downloadsEnqueue, ipcContract[IPC_CHANNELS.downloadsEnqueue], downloads.enqueue)
  handle(IPC_CHANNELS.downloadsAction, ipcContract[IPC_CHANNELS.downloadsAction], downloads.action)
}

function handle<A extends readonly unknown[], Result extends z.ZodType>(
  channel: string,
  contract: { args: ArgsSchema<A>; result: Result },
  handler: (...args: A) => z.output<Result> | Promise<z.output<Result>>
): void {
  ipcMain.handle(channel, async (_event: IpcMainInvokeEvent, ...rawArgs: unknown[]): Promise<IpcResult<z.output<Result>>> => {
    const parsedArgs = contract.args.safeParse(rawArgs)
    if (!parsedArgs.success) {
      return { ok: false, error: { code: 'bad_request', message: 'Некорректный аргумент команды' } }
    }

    try {
      const data = await handler(...parsedArgs.data)
      const parsedResult = contract.result.safeParse(data)
      if (!parsedResult.success) {
        return { ok: false, error: { code: 'unknown', message: 'Некорректный ответ команды' } }
      }
      return { ok: true, data: parsedResult.data }
    } catch (error) {
      return { ok: false, error: toAppError(error) }
    }
  })
}
