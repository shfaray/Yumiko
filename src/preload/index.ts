import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS, IPC_EVENTS } from '../shared/channels'
import type { CacheUpdatedEvent } from '../shared/domain'
import type { YumikoApi } from '../shared/ipc'
import type { SettingsPatch } from '../shared/settings'

const api: YumikoApi = {
  settings: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.settingsGet),
    set: (patch: SettingsPatch) => ipcRenderer.invoke(IPC_CHANNELS.settingsSet, patch)
  },
  catalog: {
    home: () => ipcRenderer.invoke(IPC_CHANNELS.catalogHome),
    search: (query) => ipcRenderer.invoke(IPC_CHANNELS.catalogSearch, query),
    genres: () => ipcRenderer.invoke(IPC_CHANNELS.catalogGenres)
  },
  title: {
    get: (id: number) => ipcRenderer.invoke(IPC_CHANNELS.titleGet, { id }),
    episodes: (id: number) => ipcRenderer.invoke(IPC_CHANNELS.titleEpisodes, { id })
  },
  progress: {
    save: (args) => ipcRenderer.invoke(IPC_CHANNELS.progressSave, args),
    get: (titleId: number, episodeNumber: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.progressGet, { titleId, episodeNumber }),
    continueWatching: () => ipcRenderer.invoke(IPC_CHANNELS.progressContinue)
  },
  library: {
    list: (status) => ipcRenderer.invoke(IPC_CHANNELS.libraryList, { status }),
    setStatus: (titleId: number, status) => ipcRenderer.invoke(IPC_CHANNELS.librarySetStatus, { titleId, status })
  },
  history: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.historyList),
    remove: (titleId: number, episodeNumber: number) =>
      ipcRenderer.invoke(IPC_CHANNELS.historyRemove, { titleId, episodeNumber })
  },
  stream: {
    resolve: (args) => ipcRenderer.invoke(IPC_CHANNELS.streamResolve, args),
    dubQuality: (args) => ipcRenderer.invoke(IPC_CHANNELS.streamDubQuality, args),
    close: () => ipcRenderer.invoke(IPC_CHANNELS.streamClose),
    finishPreparation: (id, activate) => ipcRenderer.invoke(IPC_CHANNELS.streamFinishPreparation, id, activate)
  },
  downloads: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.downloadsList),
    options: (target) => ipcRenderer.invoke(IPC_CHANNELS.downloadsOptions, target),
    enqueue: (args) => ipcRenderer.invoke(IPC_CHANNELS.downloadsEnqueue, args),
    action: (id, action) => ipcRenderer.invoke(IPC_CHANNELS.downloadsAction, id, action)
  },
  events: {
    onDownloadsChanged: (listener) => {
      const handler = (): void => listener()
      ipcRenderer.on(IPC_EVENTS.downloadsChanged, handler)
      return () => { ipcRenderer.removeListener(IPC_EVENTS.downloadsChanged, handler) }
    },
    onCacheUpdated: (listener) => {
      const handler = (_event: unknown, payload: CacheUpdatedEvent): void => listener(payload)
      ipcRenderer.on(IPC_EVENTS.cacheUpdated, handler)
      return () => {
        ipcRenderer.removeListener(IPC_EVENTS.cacheUpdated, handler)
      }
    }
  }
}

if (process.contextIsolated) {
  contextBridge.exposeInMainWorld('yumiko', api)
} else {
  // contextIsolation выключен только при отладке; основной путь — выше.
  Object.assign(globalThis, { yumiko: api })
}
