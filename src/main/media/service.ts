import type { ResolvedStream, StreamResolveArgs, TitleEpisodes } from '../../shared/domain'
import { createStreamProxy, type StreamProxy } from './proxy'
import { episodeCandidates, resolveInternal, type InternalStream } from './resolve'
import type { StreamFetch } from './http'

export interface StreamServiceDeps {
  episodes: (titleId: number) => Promise<{ data: TitleEpisodes }>
  fetch: StreamFetch
  now?: () => number
}

export interface StreamService {
  resolve: (args: StreamResolveArgs) => Promise<ResolvedStream>
  close: () => Promise<boolean>
  dispose: () => Promise<void>
}

function buildMaster(internal: InternalStream): string {
  const lines = ['#EXTM3U', '#EXT-X-VERSION:3']
  for (const variant of internal.variants) {
    lines.push(`#EXT-X-STREAM-INF:BANDWIDTH=${variant.bandwidth ?? 1_000_000},NAME="${variant.label}"`)
    lines.push(variant.url)
  }
  return lines.join('\n')
}

/**
 * Одна сессия просмотра: резолв, прокси, закрытие старой сессии. Рендерер
 * получает только локальный URL и метаданные для UI.
 */
export function createStreamService({ episodes, fetch, now = Date.now }: StreamServiceDeps): StreamService {
  let proxy: StreamProxy | null = null
  let generation = 0

  async function closeProxy(): Promise<boolean> {
    const current = proxy
    proxy = null
    if (!current) {
      return false
    }
    await current.stop()
    return true
  }

  async function open(internal: InternalStream, args: StreamResolveArgs, ticket: number): Promise<ResolvedStream> {
    await closeProxy()
    const session = createStreamProxy({ fetch })
    await session.start()
    if (ticket !== generation) {
      // Плеер закрыли, пока шёл резолв: не оставляем висящий порт.
      await session.stop()
      throw new Error('Сессия просмотра закрыта')
    }
    proxy = session

    try {
      let masterUrl: string
      if (internal.master) {
        masterUrl = session.publish(internal.master.url, internal.master.headers, 'master.m3u8')
      } else {
        const variants = internal.variants.map((variant) => ({
          ...variant,
          url: session.publish(variant.url, variant.headers, `${variant.id}.m3u8`)
        }))
        masterUrl = session.publishText(buildMaster({ ...internal, variants }))
      }

      const subtitles = internal.subtitles.map((track) => ({
        id: track.id,
        label: track.label,
        language: track.language,
        kind: track.kind,
        url: session.publish(track.url, track.headers, `${track.id}.vtt`)
      }))

      return {
        ok: true,
        id: `${internal.playerId}:${args.titleId}:${args.episodeNumber}`,
        playerId: internal.playerId,
        player: internal.player,
        kind: 'hls',
        url: masterUrl,
        urlKind: internal.urlKind,
        qualities: internal.variants.map((variant) => ({
          id: variant.id,
          label: variant.label,
          height: variant.height,
          bandwidth: variant.bandwidth,
          declared: variant.declared
        })),
        audio: internal.audio.map((track) => ({
          id: track.id,
          label: track.label,
          language: track.language,
          default: track.isDefault,
          kind: 'muxed'
        })),
        subtitles,
        expiresAt: internal.expiresAt,
        resolvedAt: now(),
        durationHint: internal.durationHint,
        dub: internal.dub
      }
    } catch (error) {
      await closeProxy()
      throw error
    }
  }

  return {
    resolve: async (args) => {
      const ticket = generation + 1
      generation = ticket
      const { data } = await episodes(args.titleId)
      const candidates = episodeCandidates(data.dubs, args)
      const tried: { playerId: number; player: string; reason: string }[] = []

      for (const candidate of candidates) {
        if (ticket !== generation) {
          break
        }
        try {
          const internal = await resolveInternal(
            candidate.playerId,
            candidate.episode.iframeUrl,
            candidate.dub,
            fetch
          )
          internal.durationHint = candidate.episode.duration > 0 ? candidate.episode.duration : null
          return await open(internal, args, ticket)
        } catch (error) {
          tried.push({
            playerId: candidate.playerId,
            player: candidate.player,
            reason: error instanceof Error ? error.message : 'Не удалось получить поток'
          })
        }
      }

      return { ok: false, reason: 'stream_unsupported', tried }
    },

    close: async () => {
      generation += 1
      return closeProxy()
    },

    dispose: async () => {
      generation += 1
      await closeProxy()
    }
  }
}
