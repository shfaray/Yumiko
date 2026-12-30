/**
 * Разбор и перезапись HLS-плейлистов. Чистые функции: main передаёт текст
 * плейлиста и функцию переписывания URI, никакого I/O здесь нет.
 */

export interface HlsVariant {
  uri: string
  bandwidth: number | null
  width: number | null
  height: number | null
  name: string | null
}

export interface HlsRendition {
  type: string
  groupId: string
  name: string
  language: string | null
  uri: string | null
  isDefault: boolean
}

export interface HlsMaster {
  variants: HlsVariant[]
  renditions: HlsRendition[]
}

export interface HlsMedia {
  targetDuration: number | null
  mapUri: string | null
  keyUri: string | null
  segments: string[]
}

/** Атрибуты тега HLS: `KEY=value,KEY="quoted, value"`. */
export function parseAttributeList(input: string): Record<string, string> {
  const result: Record<string, string> = {}
  let index = 0

  while (index < input.length) {
    while (index < input.length && (input[index] === ',' || input[index] === ' ')) {
      index += 1
    }
    if (index >= input.length) {
      break
    }

    const keyStart = index
    while (index < input.length && input[index] !== '=') {
      index += 1
    }
    if (index >= input.length) {
      break
    }
    const key = input.slice(keyStart, index).trim()
    index += 1

    let value: string
    if (input[index] === '"') {
      index += 1
      const valueStart = index
      while (index < input.length && input[index] !== '"') {
        index += 1
      }
      value = input.slice(valueStart, index)
      index += 1
    } else {
      const valueStart = index
      while (index < input.length && input[index] !== ',') {
        index += 1
      }
      value = input.slice(valueStart, index).trim()
    }

    if (key) {
      result[key] = value
    }
  }

  return result
}

function parseNumber(value: string | undefined): number | null {
  if (value === undefined || value === '') {
    return null
  }
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function resolveUri(uri: string, baseUrl: string): string {
  try {
    return new URL(uri, baseUrl).toString()
  } catch {
    return uri
  }
}

export function isMasterPlaylist(text: string): boolean {
  return text.includes('#EXT-X-STREAM-INF')
}

export function parseMasterPlaylist(text: string, baseUrl: string): HlsMaster {
  const lines = text.split(/\r?\n/)
  const variants: HlsVariant[] = []
  const renditions: HlsRendition[] = []
  let pending: Record<string, string> | null = null

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) {
      continue
    }

    if (line.startsWith('#EXT-X-STREAM-INF:')) {
      pending = parseAttributeList(line.slice('#EXT-X-STREAM-INF:'.length))
      continue
    }

    if (line.startsWith('#EXT-X-MEDIA:')) {
      const attributes = parseAttributeList(line.slice('#EXT-X-MEDIA:'.length))
      if (attributes.TYPE && attributes.NAME) {
        renditions.push({
          type: attributes.TYPE,
          groupId: attributes['GROUP-ID'] ?? '',
          name: attributes.NAME,
          language: attributes.LANGUAGE ?? null,
          uri: attributes.URI ? resolveUri(attributes.URI, baseUrl) : null,
          isDefault: attributes.DEFAULT === 'YES'
        })
      }
      continue
    }

    if (line.startsWith('#')) {
      continue
    }

    if (pending) {
      const resolution = pending.RESOLUTION ?? ''
      const [width, height] = resolution.split('x').map((part) => parseNumber(part))
      variants.push({
        uri: resolveUri(line, baseUrl),
        bandwidth: parseNumber(pending.BANDWIDTH),
        width: width ?? null,
        height: height ?? null,
        name: pending.NAME ?? null
      })
      pending = null
    }
  }

  return { variants, renditions }
}

export function parseMediaPlaylist(text: string, baseUrl: string): HlsMedia {
  const segments: string[] = []
  let targetDuration: number | null = null
  let mapUri: string | null = null
  let keyUri: string | null = null

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) {
      continue
    }
    if (line.startsWith('#EXT-X-TARGETDURATION:')) {
      targetDuration = parseNumber(line.slice('#EXT-X-TARGETDURATION:'.length))
      continue
    }
    if (line.startsWith('#EXT-X-MAP:')) {
      const attributes = parseAttributeList(line.slice('#EXT-X-MAP:'.length))
      mapUri = attributes.URI ? resolveUri(attributes.URI, baseUrl) : null
      continue
    }
    if (line.startsWith('#EXT-X-KEY:')) {
      const attributes = parseAttributeList(line.slice('#EXT-X-KEY:'.length))
      keyUri = attributes.URI ? resolveUri(attributes.URI, baseUrl) : null
      continue
    }
    if (!line.startsWith('#')) {
      segments.push(resolveUri(line, baseUrl))
    }
  }

  return { targetDuration, mapUri, keyUri, segments }
}

/**
 * Переписывает все URI плейлиста (варианты, сегменты, `EXT-X-MAP`,
 * `EXT-X-KEY`, `EXT-X-MEDIA`) в локальные адреса прокси.
 */
export function rewritePlaylist(
  text: string,
  baseUrl: string,
  rewriteUri: (absoluteUrl: string) => string
): string {
  const output: string[] = []

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trimEnd()
    if (!line) {
      output.push(line)
      continue
    }

    if (line.startsWith('#')) {
      output.push(line.replace(/URI="([^"]+)"/g, (_match, uri: string) => `URI="${rewriteUri(resolveUri(uri, baseUrl))}"`))
      continue
    }

    output.push(rewriteUri(resolveUri(line.trim(), baseUrl)))
  }

  return output.join('\n')
}

export function isPlaylistUrl(url: string): boolean {
  try {
    const path = new URL(url).pathname
    return path.endsWith('.m3u8') || path.includes('.m3u8')
  } catch {
    return url.includes('.m3u8')
  }
}
