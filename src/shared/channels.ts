/**
 * Имена IPC-каналов. Отдельный модуль без зависимостей: его импортирует
 * preload, который не тянет zod в песочницу.
 */
export const IPC_CHANNELS = {
  settingsGet: 'settings.get',
  settingsSet: 'settings.set'
} as const

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS]
