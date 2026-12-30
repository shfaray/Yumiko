import { z } from 'zod'
import { IPC_CHANNELS } from './channels'
import type { AppError } from './errors'
import { settingsPatchSchema, settingsSchema } from './settings'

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
  }
} as const

export type IpcContract = typeof ipcContract
export type IpcChannel = keyof IpcContract
export type IpcArgs<C extends IpcChannel> = z.output<IpcContract[C]['args']>
export type IpcData<C extends IpcChannel> = z.output<IpcContract[C]['result']>

export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: AppError }

/** Типизированный клиент, который preload выставляет в window.yumiko. */
export interface YumikoApi {
  settings: {
    get: () => Promise<IpcResult<z.output<typeof settingsSchema>>>
    set: (patch: z.input<typeof settingsPatchSchema>) => Promise<IpcResult<z.output<typeof settingsSchema>>>
  }
}
