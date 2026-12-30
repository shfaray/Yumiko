'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('yumiko', {
  getStream: () => ipcRenderer.invoke('stream:get'),
});
