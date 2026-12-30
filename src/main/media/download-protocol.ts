import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { Readable } from 'node:stream'

export const DOWNLOAD_SCHEME = 'yumi-media'

export function createDownloadHandler(localPath: (id: string) => string | null) {
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url)
    const id = url.pathname.slice(1)
    const path = url.hostname === 'download' && !url.port && !url.search ? localPath(id) : null
    if (!path) return new Response(null, { status: 404 })
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } })
    }
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW).catch(() => null)
    if (!file) return new Response(null, { status: 404 })
    let streaming = false
    try {
      const stat = await file.stat()
      if (!stat.isFile() || !stat.size) return new Response(null, { status: 404 })
      const size = stat.size
      const range = request.headers.get('range')
      let start = 0
      let end = size - 1
      if (range !== null) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range)
        if (match?.[1]) {
          start = Number(match[1])
          if (match[2]) end = Math.min(end, Number(match[2]))
        } else if (match?.[2] && Number(match[2]) > 0) {
          start = Math.max(0, size - Number(match[2]))
        } else {
          start = size
        }
        if (start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } })
      }
      const headers = new Headers({ 'content-type': 'video/mp4', 'accept-ranges': 'bytes',
        'content-length': String(end - start + 1), 'cache-control': 'no-store' })
      if (range !== null) headers.set('content-range', `bytes ${start}-${end}/${size}`)
      const status = range === null ? 200 : 206
      if (request.method === 'HEAD') return new Response(null, { status, headers })
      const stream = file.createReadStream({ start, end, signal: request.signal })
      const response = new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { status, headers })
      streaming = true
      return response
    } finally {
      if (!streaming) await file.close()
    }
  }
}
