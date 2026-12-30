/** Kodik: разбор embed-страницы, обфусцированного `src` и ответа `/ftor`. */

export interface KodikEmbed {
  type: string
  videoId: string
  hash: string
  params: Record<string, string>
}

export interface KodikQuality {
  qualityKey: string
  declaredHeight: number | null
  url: string
}

const SHIFT = 18

/** Kodik сдвигает буквы на +18 по кругу, затем base64-декодирует путь. */
export function decodeKodikSrc(src: string): string {
  if (src.includes('//')) {
    return src
  }

  const shifted = Array.from(src)
    .map((char) => {
      const code = char.charCodeAt(0)
      const isUpper = code >= 65 && code <= 90
      const isLower = code >= 97 && code <= 122
      if (!isUpper && !isLower) {
        return char
      }
      const max = isUpper ? 90 : 122
      let next = code + SHIFT
      if (next > max) {
        next -= 26
      }
      return String.fromCharCode(next)
    })
    .join('')

  const padded = shifted + '='.repeat((4 - (shifted.length % 4)) % 4)
  return atob(padded)
}

function pickHash(html: string, embedUrl: string): string | null {
  const fromHtml = html.match(/\/seria\/\d+\/([0-9a-f]{32})/)
  if (fromHtml?.[1]) {
    return fromHtml[1]
  }
  const fromUrl = embedUrl.match(/\/(?:season|seria|video)\/\d+\/([0-9a-f]{32})/)
  return fromUrl?.[1] ?? null
}

export function parseKodikEmbed(html: string, embedUrl: string): KodikEmbed {
  const type = html.match(/var type = "([^"]+)"/)?.[1]
  const videoId = html.match(/var videoId = "([^"]+)"/)?.[1]
  const rawParams = html.match(/var urlParams = '(.*?)';/)?.[1]
  const hash = pickHash(html, embedUrl)

  if (!type || !videoId || !rawParams || !hash) {
    throw new Error('Kodik: embed-страница изменилась')
  }

  let params: Record<string, string>
  try {
    const parsed: unknown = JSON.parse(rawParams)
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('not an object')
    }
    params = Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).map(([key, value]) => [key, value === null ? '' : String(value)])
    )
  } catch {
    throw new Error('Kodik: не разобрать urlParams')
  }

  return { type, videoId, hash, params }
}

/** Тело `POST /ftor`; `ref` отправляется раскодированным. */
export function buildKodikForm(embed: KodikEmbed): Record<string, string> {
  const { params } = embed
  const form: Record<string, string> = {
    d: params.d ?? '',
    d_sign: params.d_sign ?? '',
    pd: params.pd ?? '',
    pd_sign: params.pd_sign ?? '',
    ref: decodeURIComponent(params.ref ?? ''),
    ref_sign: params.ref_sign ?? '',
    type: embed.type,
    id: embed.videoId,
    hash: embed.hash
  }
  return form
}

/** `links` из `/ftor`: ключи качества и зашифрованные `src`. */
export function parseKodikLinks(payload: unknown): KodikQuality[] {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Kodik: пустой ответ /ftor')
  }
  const links = (payload as { links?: unknown }).links
  if (!links || typeof links !== 'object') {
    throw new Error('Kodik: нет ссылок на поток')
  }

  const qualities: KodikQuality[] = []
  for (const [qualityKey, entries] of Object.entries(links as Record<string, unknown>)) {
    if (!Array.isArray(entries)) {
      continue
    }
    const first = entries.find(
      (entry): entry is { src: string } =>
        Boolean(entry) && typeof entry === 'object' && typeof (entry as { src?: unknown }).src === 'string'
    )
    if (!first) {
      continue
    }
    const height = Number(qualityKey)
    qualities.push({
      qualityKey,
      declaredHeight: Number.isFinite(height) ? height : null,
      url: decodeKodikSrc(first.src)
    })
  }

  qualities.sort((left, right) => (left.declaredHeight ?? 0) - (right.declaredHeight ?? 0))
  if (qualities.length === 0) {
    throw new Error('Kodik: пустой список качеств')
  }
  return qualities
}

/** Подпись Kodik `.../{hex}:YYYYMMDDHH/...` — best-effort срок жизни. */
export function kodikExpiryFromUrl(url: string): number | null {
  const match = url.match(/:(\d{10})\//)
  if (!match?.[1]) {
    return null
  }
  const raw = match[1]
  const timestamp = Date.parse(
    `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}T${raw.slice(8, 10)}:00:00+03:00`
  )
  return Number.isFinite(timestamp) ? timestamp : null
}
