import type { YumikoApi } from '../shared/ipc'

declare global {
  interface Window {
    yumiko: YumikoApi
  }
}

export {}
