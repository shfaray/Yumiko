import { net } from 'electron'
import { AppFailure } from '../errors'

const BASE_URL = 'https://api.yani.tv'
const REQUEST_TIMEOUT_MS = 15_000

/** Публичный токен приложения из документации API; заменить своим до релиза. */
const APP_TOKEN = 'wawegr8j13it4rdw'

export type SourceParams = Record<string, string | number | boolean | Array<string | number> | undefined>

export function buildUrl(path: string, params?: SourceParams): string {
  const url = new URL(path, BASE_URL)
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value === undefined) {
      continue
    }
    if (Array.isArray(value)) {
      for (const entry of value) {
        url.searchParams.append(key, String(entry))
      }
    } else {
      url.searchParams.set(key, String(value))
    }
  }
  return url.toString()
}

/** HTTP-клиент источника: только main, заголовки и тексты ошибок наружу не уходят. */
export async function fetchJson(path: string, params?: SourceParams): Promise<unknown> {
  let response: Response
  try {
    response = await net.fetch(buildUrl(path, params), {
      headers: {
        Lang: 'ru',
        'X-Application': APP_TOKEN,
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    })
  } catch {
    throw new AppFailure('offline', 'Нет соединения с источником')
  }

  if (response.status === 404) {
    throw new AppFailure('not_found', 'Источник не нашёл запрошенные данные')
  }
  if (response.status === 429) {
    throw new AppFailure('source_unavailable', 'Источник просит подождать и повторить позже')
  }
  if (!response.ok) {
    throw new AppFailure('source_unavailable', 'Источник временно недоступен')
  }

  let body: unknown
  try {
    body = await response.json()
  } catch {
    throw new AppFailure('source_changed', 'Ответ источника не разобрать')
  }

  if (body && typeof body === 'object' && 'error' in body) {
    const error = body as { error?: unknown }
    const message = typeof error.error === 'string' ? error.error : ''
    if (/not found/i.test(message)) {
      throw new AppFailure('not_found', 'Источник не нашёл запрошенные данные')
    }
    throw new AppFailure('source_unavailable', 'Источник вернул ошибку')
  }

  return body
}

export async function fetchBinary(url: string): Promise<{ body: Buffer; contentType: string }> {
  let response: Response
  try {
    response = await net.fetch(url, {
      headers: { Accept: 'image/avif,image/webp,image/*' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    })
  } catch {
    throw new AppFailure('offline', 'Нет соединения с источником')
  }

  if (!response.ok) {
    throw new AppFailure('source_unavailable', 'Не удалось загрузить постер')
  }

  const contentType = response.headers.get('content-type') ?? 'application/octet-stream'
  if (!contentType.startsWith('image/')) {
    throw new AppFailure('source_changed', 'Постер пришёл не картинкой')
  }

  return { body: Buffer.from(await response.arrayBuffer()), contentType }
}
