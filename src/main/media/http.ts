import { net } from 'electron'

/** Минимальный HTTP-контракт, который нужен резолверу и прокси. */
export interface StreamResponse {
  status: number
  headers: { get: (name: string) => string | null }
  text: () => Promise<string>
  arrayBuffer: () => Promise<ArrayBuffer>
}

export interface StreamRequestInit {
  method?: string
  headers?: Record<string, string>
  body?: string
  redirect?: 'follow' | 'error' | 'manual'
  signal?: AbortSignal
}

export type StreamFetch = (url: string, init?: StreamRequestInit) => Promise<StreamResponse>

export const CHROME_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

/** Сетевой клиент главного процесса для потоков; рендерер его не видит. */
export const electronStreamFetch: StreamFetch = (url, init) =>
  net.fetch(url, init as RequestInit) as unknown as Promise<StreamResponse>
