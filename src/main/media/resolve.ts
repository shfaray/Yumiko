import {
  buildKodikForm,
  kodikExpiryFromUrl,
  parseKodikEmbed,
  parseKodikLinks
} from '../../core/stream/kodik'
import {
  cvhPlaylistUrl,
  cvhVideoUrl,
  parseCvhEmbed,
  parseCvhPlaylist,
  parseCvhVideo,
  selectCvhItem
} from '../../core/stream/cvh'
import { isMasterPlaylist, parseMasterPlaylist, parseMediaPlaylist } from '../../core/stream/hls'
import type { EpisodeRef } from '../../shared/domain'
import { CHROME_UA, type StreamFetch } from './http'

/** Порядок деградации хостинг-плееров по стоимости резолва. */
export const PLAYER_ORDER = [4, 3] as const

export interface StreamVariantSource {
  id: string
  label: string
  height: number | null
  bandwidth: number | null
  declared: boolean
  url: string
  headers: Record<string, string>
}

export interface StreamTrackSource {
  id: string
  label: string
  language: string | null
  kind: 'subtitles' | 'captions'
  url: string
  headers: Record<string, string>
}

export interface InternalStream {
  playerId: number
  player: string
  dub: string
  master: { url: string; headers: Record<string, string> } | null
  urlKind: 'master' | 'media'
  variants: StreamVariantSource[]
  audio: { id: string; label: string; language: string | null; isDefault: boolean }[]
  subtitles: StreamTrackSource[]
  expiresAt: number | null
  durationHint: number | null
}

const PLAYER_NAMES: Record<number, string> = { 4: 'Kodik', 3: 'CVH', 2: 'Alloha', 1: 'Aksor', 12: 'Yummy' }

export function playerName(playerId: number): string {
  return PLAYER_NAMES[playerId] ?? `Плеер ${playerId}`
}

async function getText(
  fetcher: StreamFetch,
  url: string,
  headers: Record<string, string> = {}
): Promise<{ status: number; body: string }> {
  const response = await fetcher(url, {
    headers: { 'user-agent': CHROME_UA, accept: '*/*', ...headers },
    redirect: 'follow'
  })
  return { status: response.status, body: await response.text() }
}

async function getJson(
  fetcher: StreamFetch,
  url: string,
  headers: Record<string, string> = {}
): Promise<{ status: number; body: unknown }> {
  const { status, body } = await getText(fetcher, url, headers)
  if (status < 200 || status >= 300) {
    return { status, body: null }
  }
  try {
    return { status, body: JSON.parse(body) as unknown }
  } catch {
    return { status, body: null }
  }
}

async function resolveKodik(iframeUrl: string, dub: string, fetcher: StreamFetch): Promise<InternalStream> {
  const embed = await getText(fetcher, iframeUrl, { referer: 'https://ru.yummyani.me/' })
  if (embed.status !== 200) {
    throw new Error(`Kodik: embed ${embed.status}`)
  }

  const parsed = parseKodikEmbed(embed.body, iframeUrl)
  const form = new URLSearchParams(buildKodikForm(parsed)).toString()
  const response = await fetcher('https://kodikplayer.com/ftor', {
    method: 'POST',
    headers: {
      'user-agent': CHROME_UA,
      accept: '*/*',
      'content-type': 'application/x-www-form-urlencoded',
      referer: iframeUrl
    },
    body: form
  })
  if (response.status !== 200) {
    throw new Error(`Kodik: /ftor ${response.status}`)
  }
  const payload: unknown = JSON.parse(await response.text())
  const qualities = parseKodikLinks(payload)

  const checked = await Promise.all(
    qualities.map(async (quality): Promise<StreamVariantSource | null> => {
      const playlist = await getText(fetcher, quality.url)
      if (playlist.status !== 200 || !playlist.body.includes('#EXTM3U')) {
        return null
      }
      // Media playlist Kodik не содержит RESOLUTION: высота — заявленный ключ.
      const media = parseMediaPlaylist(playlist.body, quality.url)
      if (media.segments.length === 0) {
        return null
      }
      const label = quality.declaredHeight ? `${quality.declaredHeight}p` : quality.qualityKey
      return {
        id: `kodik-${quality.qualityKey}`,
        label,
        height: quality.declaredHeight,
        bandwidth: null,
        declared: true,
        url: quality.url,
        headers: {}
      }
    })
  )
  const variants = checked.filter((variant): variant is StreamVariantSource => variant !== null)

  if (variants.length === 0) {
    throw new Error('Kodik: ни одно качество не открылось')
  }

  return {
    playerId: 4,
    player: playerName(4),
    dub,
    master: null,
    urlKind: 'master',
    variants,
    audio: [{ id: 'muxed', label: dub, language: null, isDefault: true }],
    subtitles: [],
    expiresAt: kodikExpiryFromUrl(variants[0]?.url ?? ''),
    durationHint: null
  }
}

async function resolveCvh(iframeUrl: string, dub: string, fetcher: StreamFetch): Promise<InternalStream> {
  const embed = parseCvhEmbed(iframeUrl)
  const playlist = await getJson(fetcher, cvhPlaylistUrl(embed))
  if (playlist.status !== 200) {
    throw new Error(`CVH: playlist ${playlist.status}`)
  }
  const { items, vt } = parseCvhPlaylist(playlist.body)
  const item = selectCvhItem(items, embed)

  const video = await getJson(fetcher, cvhVideoUrl(item.vkId, vt), { origin: 'https://ru.yummyani.me' })
  if (video.status !== 200) {
    throw new Error(`CVH: video ${video.status}`)
  }
  const { hlsUrl, expiresAt } = parseCvhVideo(video.body)

  const master = await getText(fetcher, hlsUrl)
  if (master.status !== 200) {
    throw new Error(`CVH: master ${master.status}`)
  }
  if (!isMasterPlaylist(master.body)) {
    throw new Error('CVH: плейлист не master')
  }

  const variants: StreamVariantSource[] = parseMasterPlaylist(master.body, hlsUrl).variants.map(
    (variant, index) => ({
      id: `cvh-${variant.height ?? index}`,
      label: variant.height ? `${variant.height}p` : `Уровень ${index + 1}`,
      height: variant.height,
      bandwidth: variant.bandwidth,
      declared: false,
      url: variant.uri,
      headers: { 'user-agent': CHROME_UA }
    })
  )

  if (variants.length === 0) {
    throw new Error('CVH: master без вариантов')
  }

  return {
    playerId: 3,
    player: playerName(3),
    dub,
    master: { url: hlsUrl, headers: { 'user-agent': CHROME_UA } },
    urlKind: 'master',
    variants,
    audio: [{ id: 'muxed', label: dub, language: null, isDefault: true }],
    subtitles: [],
    expiresAt,
    durationHint: null
  }
}

export async function resolveInternal(playerId: number, iframeUrl: string, dub: string, fetcher: StreamFetch): Promise<InternalStream> {
  if (playerId === 4) {
    return resolveKodik(iframeUrl, dub, fetcher)
  }
  if (playerId === 3) {
    return resolveCvh(iframeUrl, dub, fetcher)
  }
  throw new Error(`${playerName(playerId)}: хостинг-плеер не поддерживается`)
}

export interface EpisodeCandidate {
  playerId: number
  player: string
  dub: string
  episode: EpisodeRef
}

/** Кандидаты в порядке деградации: явный плеер — первым, затем Kodik → CVH. */
export function episodeCandidates(
  dubs: { name: string; players: { id: number; name: string; episodes: EpisodeRef[] }[] }[],
  args: { episodeNumber: number; dub?: string; playerId?: number }
): EpisodeCandidate[] {
  const preferredDub = args.dub ? dubs.find((entry) => entry.name === args.dub) : undefined
  const orderedDubs = preferredDub ? [preferredDub, ...dubs.filter((entry) => entry !== preferredDub)] : dubs

  const playerOrder = args.playerId
    ? [args.playerId, ...PLAYER_ORDER.filter((id) => id !== args.playerId)]
    : [...PLAYER_ORDER]

  const candidates: EpisodeCandidate[] = []
  for (const playerId of playerOrder) {
    for (const dub of orderedDubs) {
      for (const player of dub.players) {
        if (player.id !== playerId) {
          continue
        }
        const episode = player.episodes.find((entry) => Number(entry.number) === args.episodeNumber)
        if (episode) {
          candidates.push({ playerId, player: player.name, dub: dub.name, episode })
        }
      }
    }
  }
  return candidates
}
