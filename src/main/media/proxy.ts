import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { isPlaylistUrl, rewritePlaylist } from '../../core/stream/hls'
import { CHROME_UA, type StreamFetch } from './http'

const MAX_CACHE_BYTES = 200 * 1024 * 1024

interface Resource {
  url: string
  headers: Record<string, string>
}

export interface StreamProxyOptions {
  fetch: StreamFetch
  maxCacheBytes?: number
  userAgent?: string
}

export interface StreamProxy {
  /** Базовый локальный адрес без пути; порт известен только после `start()`. */
  readonly url: string
  start: () => Promise<void>
  publish: (url: string, headers: Record<string, string>, name?: string) => string
  publishText: (text: string) => string
  stop: () => Promise<void>
}

function nameFromUrl(url: string): string {
  try {
    return new URL(url).pathname.split('/').pop() || 'resource'
  } catch {
    return 'resource'
  }
}

/**
 * Локальный HTTP-прокси сессии просмотра. Наружу торчит только
 * `http://127.0.0.1:<port>/s/<token>/…`; CDN-адреса и заголовки не покидают main.
 */
export function createStreamProxy(options: StreamProxyOptions): StreamProxy {
  const token = randomBytes(12).toString('hex')
  const resources = new Map<string, Resource>()
  const texts = new Map<string, string>()
  const cache = new Map<string, Buffer>()
  const maxCacheBytes = options.maxCacheBytes ?? MAX_CACHE_BYTES
  const userAgent = options.userAgent ?? CHROME_UA
  let cacheBytes = 0
  let server: Server | null = null
  let port = 0
  let sequence = 0

  const baseUrl = (): string => `http://127.0.0.1:${port}/s/${token}`

  function nextId(): string {
    sequence += 1
    return `${sequence.toString(36)}${randomBytes(4).toString('hex')}`
  }

  function remember(url: string, buffer: Buffer): void {
    if (cache.has(url)) {
      cacheBytes -= cache.get(url)?.length ?? 0
      cache.delete(url)
    }
    while (cacheBytes + buffer.length > maxCacheBytes && cache.size > 0) {
      const oldest = cache.keys().next().value
      if (oldest === undefined) {
        break
      }
      cacheBytes -= cache.get(oldest)?.length ?? 0
      cache.delete(oldest)
    }
    if (buffer.length > maxCacheBytes) {
      return
    }
    cache.set(url, buffer)
    cacheBytes += buffer.length
  }

  function sendText(res: ServerResponse, status: number, body: string, contentType: string): void {
    const buffer = Buffer.from(body, 'utf8')
    res.writeHead(status, {
      'content-type': contentType,
      'content-length': String(buffer.length),
      'access-control-allow-origin': '*',
      'cache-control': 'no-store'
    })
    res.end(buffer)
  }

  function notFound(res: ServerResponse): void {
    sendText(res, 404, 'not found', 'text/plain')
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const parsed = new URL(req.url ?? '/', 'http://127.0.0.1')
    const prefix = `/s/${token}/`
    if (!parsed.pathname.startsWith(prefix)) {
      notFound(res)
      return
    }
    const rest = parsed.pathname.slice(prefix.length)

    const generated = rest.match(/^m\/([a-z0-9]+)\/master\.m3u8$/)
    if (generated?.[1]) {
      const text = texts.get(generated[1])
      if (text === undefined) {
        notFound(res)
        return
      }
      sendText(res, 200, text, 'application/vnd.apple.mpegurl')
      return
    }

    const resourceMatch = rest.match(/^u\/([a-z0-9]+)\/(.*)$/)
    const resourceId = resourceMatch?.[1]
    if (!resourceId) {
      notFound(res)
      return
    }
    const resource = resources.get(resourceId)
    if (!resource) {
      notFound(res)
      return
    }

    const range = typeof req.headers.range === 'string' ? req.headers.range : undefined
    const headers: Record<string, string> = {
      'user-agent': userAgent,
      accept: '*/*',
      ...resource.headers
    }
    if (range) {
      headers.range = range
    }

    if (!range && !isPlaylistUrl(resource.url) && cache.has(resource.url)) {
      const cached = cache.get(resource.url) as Buffer
      res.writeHead(200, {
        'content-type': 'application/octet-stream',
        'content-length': String(cached.length),
        'accept-ranges': 'bytes',
        'access-control-allow-origin': '*'
      })
      res.end(req.method === 'HEAD' ? undefined : cached)
      return
    }

    let upstream
    try {
      upstream = await options.fetch(resource.url, { headers, redirect: 'follow' })
    } catch {
      sendText(res, 502, 'upstream failed', 'text/plain')
      return
    }

    if (upstream.status >= 400) {
      res.writeHead(upstream.status, {
        'content-type': 'text/plain',
        'access-control-allow-origin': '*',
        'x-yumiko-upstream-status': String(upstream.status),
        'x-yumiko-expired': upstream.status === 403 || upstream.status === 401 ? '1' : '0'
      })
      res.end(`upstream ${upstream.status}`)
      return
    }

    const contentType = upstream.headers.get('content-type') ?? ''
    const playlist = /mpegurl/i.test(contentType) || isPlaylistUrl(resource.url)
    if (playlist) {
      const text = await upstream.text()
      const rewritten = rewritePlaylist(text, resource.url, (absolute) =>
        proxy.publish(absolute, resource.headers, nameFromUrl(absolute))
      )
      sendText(res, 200, rewritten, 'application/vnd.apple.mpegurl')
      return
    }

    const buffer = Buffer.from(await upstream.arrayBuffer())
    const contentRange = upstream.headers.get('content-range')
    const partial = Boolean(range) && (upstream.status === 206 || Boolean(contentRange))
    if (!range && !partial) {
      remember(resource.url, buffer)
    }

    const outHeaders: Record<string, string> = {
      'content-type': contentType || 'application/octet-stream',
      'content-length': String(buffer.length),
      'accept-ranges': 'bytes',
      'access-control-allow-origin': '*',
      'access-control-expose-headers': 'content-range, content-length, accept-ranges'
    }
    if (contentRange) {
      outHeaders['content-range'] = contentRange
    }
    res.writeHead(partial ? 206 : 200, outHeaders)
    res.end(req.method === 'HEAD' ? undefined : buffer)
  }

  const proxy: StreamProxy = {
    get url() {
      return baseUrl()
    },

    start: async () => {
      if (server) {
        return
      }
      server = createServer((req, res) => {
        void handle(req, res).catch(() => {
          if (!res.headersSent) {
            sendText(res, 502, 'proxy error', 'text/plain')
          } else {
            res.end()
          }
        })
      })
      await new Promise<void>((resolve) => {
        server?.listen(0, '127.0.0.1', () => resolve())
      })
      const address = server.address()
      if (!address || typeof address === 'string') {
        throw new Error('Прокси не получил порт')
      }
      port = address.port
    },

    publish: (url, headers, name) => {
      const id = nextId()
      resources.set(id, { url, headers })
      return `${baseUrl()}/u/${id}/${name ?? nameFromUrl(url)}`
    },

    publishText: (text) => {
      const id = nextId()
      texts.set(id, text)
      return `${baseUrl()}/m/${id}/master.m3u8`
    },

    stop: async () => {
      const running = server
      server = null
      port = 0
      resources.clear()
      texts.clear()
      cache.clear()
      cacheBytes = 0
      if (running) {
        running.closeAllConnections?.()
        await new Promise<void>((resolve) => running.close(() => resolve()))
      }
    }
  }

  return proxy
}
