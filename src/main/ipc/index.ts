import { BrowserWindow, ipcMain, type IpcMainInvokeEvent } from 'electron'
import type { z } from 'zod'
import { IPC_CHANNELS, IPC_EVENTS } from '../../shared/channels'
import { ipcContract, type IpcResult } from '../../shared/ipc'
import { AppFailure, toAppError } from '../errors'
import type { SettingsStore } from '../settings'
import type { SourceClient } from '../source/client'

export interface IpcDependencies {
  settings: SettingsStore
  source: SourceClient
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
export function registerIpcHandlers({ settings, source }: IpcDependencies): void {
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
