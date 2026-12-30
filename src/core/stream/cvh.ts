/** CVH (cdnvideohub → OK.ru): разбор embed-параметров, плейлиста и ответа video. */

export interface CvhEmbed {
  animeId: string
  episode: string
  dubbingCode: string | null
}

export interface CvhItem {
  vkId: string
  voiceStudio: string
  voiceType: string
  episode: string | null
}

export interface CvhVideo {
  hlsUrl: string
  expiresAt: number | null
}

const PLAYLIST_BASE = 'https://plapi.cdnvideohub.com/api/v1/player/sv/playlist'
const VIDEO_BASE = 'https://plapi.cdnvideohub.com/api/v1/player/sv/video'

export function parseCvhEmbed(iframeUrl: string): CvhEmbed {
  let url: URL
  try {
    url = new URL(iframeUrl)
  } catch {
    throw new Error('CVH: некорректная embed-ссылка')
  }
  const animeId = url.searchParams.get('anime_id')
  if (!animeId) {
    throw new Error('CVH: в embed нет anime_id')
  }
  return {
    animeId,
    episode: url.searchParams.get('episode') ?? '1',
    dubbingCode: url.searchParams.get('dubbing_code')
  }
}

export function cvhPlaylistUrl(embed: CvhEmbed): string {
  const params = new URLSearchParams({
    pub: '745',
    aggr: 'mali',
    id: embed.animeId,
    inct: 'true',
    ep: embed.episode
  })
  return `${PLAYLIST_BASE}?${params.toString()}`
}

export function cvhVideoUrl(vkId: string, vt: string): string {
  return `${VIDEO_BASE}/${encodeURIComponent(vkId)}?vt=${encodeURIComponent(vt)}`
}

export function parseCvhPlaylist(payload: unknown): { items: CvhItem[]; vt: string } {
  if (!payload || typeof payload !== 'object') {
    throw new Error('CVH: пустой плейлист')
  }
  const body = payload as { items?: unknown; vt?: unknown }
  if (!Array.isArray(body.items) || typeof body.vt !== 'string') {
    throw new Error('CVH: плейлист изменился')
  }

  const items = body.items.flatMap((raw): CvhItem[] => {
    if (!raw || typeof raw !== 'object') {
      return []
    }
    const entry = raw as Record<string, unknown>
    if (typeof entry.vkId !== 'string' || typeof entry.voiceStudio !== 'string') {
      return []
    }
    return [
      {
        vkId: entry.vkId,
        voiceStudio: entry.voiceStudio,
        voiceType: typeof entry.voiceType === 'string' ? entry.voiceType : '',
        episode: entry.episode === undefined || entry.episode === null ? null : String(entry.episode)
      }
    ]
  })

  return { items, vt: body.vt }
}

/**
 * Берём дорожку выбранной озвучки, а не первый элемент с нужным эпизодом:
 * чужой студийный дубль — типичная ловушка.
 */
export function selectCvhItem(items: CvhItem[], embed: CvhEmbed): CvhItem {
  const wantedVoice = embed.dubbingCode
    ? items.filter((item) => item.voiceStudio === embed.dubbingCode)
    : items
  const candidates = wantedVoice.filter((item) => item.episode === null || item.episode === embed.episode)
  const item = candidates[0] ?? wantedVoice[0] ?? items[0]
  if (!item) {
    throw new Error('CVH: в плейлисте нет дорожки озвучки')
  }
  return item
}

export function parseCvhVideo(payload: unknown): CvhVideo {
  if (!payload || typeof payload !== 'object') {
    throw new Error('CVH: пустой ответ video')
  }
  const body = payload as { status?: unknown; sources?: unknown }
  if (body.status !== 'STATUS_OK') {
    throw new Error('CVH: поток недоступен')
  }
  const sources = body.sources as { hlsUrl?: unknown } | undefined
  if (!sources || typeof sources.hlsUrl !== 'string' || !sources.hlsUrl) {
    throw new Error('CVH: нет HLS-ссылки')
  }
  return { hlsUrl: sources.hlsUrl, expiresAt: cvhExpiryFromUrl(sources.hlsUrl) }
}

export function cvhExpiryFromUrl(url: string): number | null {
  try {
    const raw = new URL(url).searchParams.get('expires')
    if (!raw) {
      return null
    }
    const value = Number(raw)
    if (!Number.isFinite(value)) {
      return null
    }
    // CDN отдаёт либо epoch-секунды, либо уже миллисекунды.
    return raw.length >= 13 ? value : value * 1000
  } catch {
    return null
  }
}
