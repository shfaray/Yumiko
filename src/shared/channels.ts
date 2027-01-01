/**
 * Имена IPC-каналов. Отдельный модуль без зависимостей: его импортирует
 * preload, который не тянет zod в песочницу.
 */
export const IPC_CHANNELS = {
  settingsGet: 'settings.get',
  settingsSet: 'settings.set',
  catalogHome: 'catalog.home',
  catalogSearch: 'catalog.search',
  catalogGenres: 'catalog.genres',
  titleGet: 'title.get',
  titleEpisodes: 'title.episodes',
  progressSave: 'progress.save',
  progressGet: 'progress.get',
  progressContinue: 'progress.continueWatching',
  libraryList: 'library.list',
  librarySetStatus: 'library.setStatus',
  historyList: 'history.list',
  historyRemove: 'history.remove',
  streamResolve: 'stream.resolve',
  streamDubQuality: 'stream.dubQuality',
  streamClose: 'stream.close',
  streamFinishPreparation: 'stream.finishPreparation',
  downloadsList: 'downloads.list',
  downloadsOptions: 'downloads.options',
  downloadsEnqueue: 'downloads.enqueue',
  downloadsAction: 'downloads.action'
} as const

export const IPC_EVENTS = {
  cacheUpdated: 'cache.updated',
  downloadsChanged: 'downloads.changed'
} as const

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS]
export type IpcEvent = (typeof IPC_EVENTS)[keyof typeof IPC_EVENTS]
