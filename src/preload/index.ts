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
  events: {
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
