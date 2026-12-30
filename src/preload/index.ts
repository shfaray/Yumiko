import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS } from '../shared/channels'
import type { YumikoApi } from '../shared/ipc'
import type { SettingsPatch } from '../shared/settings'

const api: YumikoApi = {
  settings: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.settingsGet),
    set: (patch: SettingsPatch) => ipcRenderer.invoke(IPC_CHANNELS.settingsSet, patch)
  }
}

if (process.contextIsolated) {
  contextBridge.exposeInMainWorld('yumiko', api)
} else {
  // contextIsolation выключен только при отладке; основной путь — выше.
  Object.assign(globalThis, { yumiko: api })
}
