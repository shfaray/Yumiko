import { readFile } from 'node:fs/promises'
import { protocol } from 'electron'
import type { PosterCache } from '../source/posters'
import { DOWNLOAD_SCHEME } from './download-protocol'

export const POSTER_SCHEME = 'yumi-poster'

/** Регистрируется до app.whenReady: без этого scheme не работает в <img>. */
export function registerPosterScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: POSTER_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true }
    },
    { scheme: DOWNLOAD_SCHEME, privileges: { standard: true, secure: true, stream: true } }
  ])
}

function posterUrlFromRequest(requestUrl: string): string | null {
  try {
    const url = new URL(requestUrl)
    const encoded = url.pathname.replace(/^\//, '')
    const posterUrl = decodeURIComponent(encoded)
    return posterUrl.startsWith('https://static.yani.tv/') ? posterUrl : null
  } catch {
    return null
  }
}

/** Отдаёт постеры из локального кеша; сеть в рендерер не попадает. */
export function registerPosterProtocol(cache: PosterCache): void {
  protocol.handle(POSTER_SCHEME, async (request) => {
    const posterUrl = posterUrlFromRequest(request.url)
    if (!posterUrl) {
      return new Response('', { status: 400 })
    }

    try {
      const file = await cache.ensure(posterUrl)
      const body = await readFile(file.path)
      return new Response(body, {
        headers: {
          'content-type': file.contentType,
          'cache-control': 'public, max-age=31536000, immutable'
        }
      })
    } catch {
      return new Response('', { status: 404 })
    }
  })
}
