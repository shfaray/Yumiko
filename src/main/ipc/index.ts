import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import type { z } from 'zod'
import { IPC_CHANNELS } from '../../shared/channels'
import { ipcContract, type IpcResult } from '../../shared/ipc'
import { AppFailure, toAppError } from '../errors'
import type { SettingsStore } from '../settings'

export interface IpcDependencies {
  settings: SettingsStore
}

interface ArgsSchema<A extends readonly unknown[]> {
  safeParse: (
    input: unknown
  ) => { success: true; data: A } | { success: false; error: z.ZodError }
}

/**
 * Регистрирует доменные команды. Аргументы валидируются zod до вызова
 * домена, невалидный аргумент — `bad_request`, а не падение main.
 */
export function registerIpcHandlers({ settings }: IpcDependencies): void {
  handle(IPC_CHANNELS.settingsGet, ipcContract[IPC_CHANNELS.settingsGet], () => settings.get())

  handle(IPC_CHANNELS.settingsSet, ipcContract[IPC_CHANNELS.settingsSet], (patch) => {
    try {
      return settings.set(patch)
    } catch {
      throw new AppFailure('bad_request', 'Некорректные настройки')
    }
  })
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
