import { createHash } from 'node:crypto'
import { mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import mux from 'mux.js'
import { parseAttributeList, parseMediaPlaylist } from '../../core/stream/hls'
import { AppFailure } from '../errors'
import type { StreamFetch } from './http'
import type { StreamVariantSource } from './resolve'

export function unsupportedDownload(): AppFailure {
  return new AppFailure('stream_unsupported', 'Этот поток нельзя скачать')
}

export async function loadDownloadPlaylist(fetch: StreamFetch, variant: StreamVariantSource, signal?: AbortSignal) {
  const response = await fetch(variant.url, { headers: variant.headers, signal })
  if (response.status === 403 || response.status === 404) {
    throw new AppFailure('stream_expired', 'Ссылка на поток устарела')
  }
  if (response.status !== 200) {
    throw new AppFailure('source_unavailable', 'Хостинг-плеер не отдал плейлист')
  }
  const text = await response.text()
  const lines = text.split(/\r?\n/).map((line) => line.trim())
  const mapTags = lines.filter((line) => line.startsWith('#EXT-X-MAP:'))
  const keyTag = '#EXT-X-KEY:'
  const unsafeTag = lines.some((line) => /^#EXT-X-(STREAM-INF:|BYTERANGE:|DISCONTINUITY$|GAP$)/.test(line)
    || (line.startsWith(keyTag) && parseAttributeList(line.slice(keyTag.length)).METHOD !== 'NONE'))
  const media = parseMediaPlaylist(text, variant.url)
  if (lines[0] !== '#EXTM3U' || !lines.includes('#EXT-X-ENDLIST') || unsafeTag || media.keyUri
    || !media.segments.length || mapTags.length > 1 || (mapTags.length && (!media.mapUri || mapTags[0]?.includes('BYTERANGE')))) {
    throw unsupportedDownload()
  }
  const urls = media.mapUri ? [media.mapUri, ...media.segments] : media.segments
  if (urls.some((url) => !/^https?:\/\//i.test(url))) {
    throw unsupportedDownload()
  }
  // Подписи могут меняться при повторном резолве. Пути и порядок сегментов должны совпадать.
  const identity = urls.map((url) => new URL(url).pathname)
  const fingerprint = createHash('sha256').update(JSON.stringify([media.mapUri !== null, identity, lines.filter((line) => line.startsWith('#EXTINF:') || line.startsWith('#EXT-X-MEDIA-SEQUENCE:'))])).digest('hex')
  return { urls, fragmented: media.mapUri !== null, fingerprint }
}

async function fetchPart(fetch: StreamFetch, url: string, headers: Record<string, string>, signal: AbortSignal): Promise<Buffer> {
  for (let attempt = 0; ; attempt += 1) {
    signal.throwIfAborted()
    const response = await fetch(url, { headers, signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]) })
    if (response.status === 200) {
      const data = Buffer.from(await response.arrayBuffer())
      if (!data.length) {
        throw unsupportedDownload()
      }
      return data
    }
    if (response.status === 403 || response.status === 404) {
      throw new AppFailure('stream_expired', 'Ссылка на поток устарела')
    }
    if (attempt >= 2 || (response.status !== 429 && response.status < 500)) {
      throw new AppFailure('source_unavailable', 'Не удалось получить сегмент')
    }
    const retryAfter = Number(response.headers.get('retry-after')) * 1000
    await delay(Math.min(60_000, Math.max(retryAfter || 0, 1000 * 2 ** attempt)), undefined, { signal })
  }
}

export async function downloadHls({ fetch, variant, playlist, partDir, output, signal, onProgress }: {
  fetch: StreamFetch
  variant: StreamVariantSource
  playlist: Awaited<ReturnType<typeof loadDownloadPlaylist>>
  partDir: string
  output: string
  signal: AbortSignal
  onProgress: (bytes: number, done: number, total: number) => void
}): Promise<number> {
  const marker = join(partDir, 'playlist')
  if (await readFile(marker, 'utf8').catch(() => null) !== playlist.fingerprint) {
    await rm(partDir, { recursive: true, force: true })
    await mkdir(partDir, { recursive: true })
    await writeFile(marker, playlist.fingerprint)
  }
  const part = (index: number): string => join(partDir, String(index))
  let bytes = 0
  let done = 0
  const pending: number[] = []
  for (const index of playlist.urls.keys()) {
    signal.throwIfAborted()
    const existing = await stat(part(index)).catch(() => null)
    if (existing?.size) {
      bytes += existing.size
      done += 1
    } else {
      pending.push(index)
    }
  }
  onProgress(bytes, done, playlist.urls.length)
  const batch = new AbortController()
  const fetchSignal = AbortSignal.any([signal, batch.signal])
  let next = 0
  let failure: unknown
  await Promise.all(Array.from({ length: Math.min(4, pending.length) }, async () => {
    try {
      while (next < pending.length) {
        const index = pending[next++]!
        const data = await fetchPart(fetch, playlist.urls[index]!, variant.headers, fetchSignal)
        const path = part(index)
        await writeFile(`${path}.tmp`, data, { signal: fetchSignal })
        await rename(`${path}.tmp`, path)
        bytes += data.length
        onProgress(bytes, ++done, playlist.urls.length)
      }
    } catch (error) {
      failure ??= error
      batch.abort()
    }
  }))
  if (failure) {
    throw failure
  }

  const temporary = `${output}.tmp`
  const file = await open(temporary, 'w')
  let size = 0
  try {
    const append = async (data: Uint8Array): Promise<void> => {
      if (data.byteLength) {
        await file.writeFile(data)
        size += data.byteLength
      }
    }
    if (playlist.fragmented) {
      for (const index of playlist.urls.keys()) {
        signal.throwIfAborted()
        const data = await readFile(part(index))
        if (index === 0 && (!data.includes('moov') || data.includes('encv') || data.includes('enca') || data.includes('hvc1') || data.includes('hev1') || data.includes('av01'))) {
          throw unsupportedDownload()
        }
        await append(data)
      }
    } else {
      const muxer = new mux.mp4.Transmuxer()
      let pieces: { initSegment: Uint8Array; data: Uint8Array }[] = []
      muxer.on('data', (piece) => pieces.push(piece))
      for (const index of playlist.urls.keys()) {
        signal.throwIfAborted()
        pieces = []
        muxer.push(await readFile(part(index)))
        muxer.flush()
        if (!pieces.length) {
          throw unsupportedDownload()
        }
        for (const piece of pieces) {
          if (size === 0) {
            await append(piece.initSegment)
          }
          await append(piece.data)
        }
      }
    }
    if (!size) {
      throw unsupportedDownload()
    }
  } finally {
    await file.close()
  }
  signal.throwIfAborted()
  await rename(temporary, output)
  return size
}
