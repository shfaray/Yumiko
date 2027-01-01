import type { DubQuality, DubQualityArgs, DubQualityProbe, ResolvedStream, StreamResolveArgs, TitleEpisodes } from '../../shared/domain'
import { createStreamProxy, type StreamProxy } from './proxy'
import { episodeCandidates, resolveInternal, type InternalStream } from './resolve'
import type { StreamFetch } from './http'

export interface StreamServiceDeps {
  episodes: (titleId: number) => Promise<{ data: TitleEpisodes; offline?: boolean }>
  fetch: StreamFetch
  now?: () => number
  isOnline?: () => boolean
}

export interface StreamService {
  resolve: (args: StreamResolveArgs) => Promise<ResolvedStream>
  dubQuality: (args: DubQualityArgs) => Promise<DubQualityProbe>
  close: () => Promise<boolean>
  finishPreparation: (id: string, activate: boolean) => Promise<boolean>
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
 * Активный поток и, при ручном переходе, один подготавливаемый поток. Рендерер
 * получает только локальный URL и метаданные для UI.
 */
export function createStreamService({ episodes, fetch, now = Date.now, isOnline = () => true }: StreamServiceDeps): StreamService {
  let proxy: StreamProxy | null = null
  let preparation: { id: string; proxy: StreamProxy | null; controller: AbortController } | null = null
  let generation = 0
  let resolving: number | null = null
  let probe: AbortController | null = null
  const qualityCache = new Map<string, DubQuality>()

  function qualityKey(args: DubQualityArgs): string {
    return JSON.stringify([args.titleId, args.episodeNumber, args.dub])
  }

  function rememberQuality(args: StreamResolveArgs, internal: InternalStream): DubQuality | undefined {
    let best: DubQuality | undefined
    for (const { height, declared } of internal.variants) {
      if (height && (!best || height > best.height)) {
        best = { height, declared }
      }
    }
    if (best) {
      qualityCache.set(qualityKey({ ...args, dub: internal.dub }), best)
    }
    return best
  }

  async function dubQuality(args: DubQualityArgs): Promise<DubQualityProbe> {
    const cached = qualityCache.get(qualityKey(args))
    if (cached) {
      return { status: 'found', quality: cached }
    }
    if (args.cachedOnly) {
      return { status: 'unavailable' }
    }
    if (!isOnline()) {
      return { status: 'offline' }
    }
    if (probe || proxy || resolving !== null) {
      return { status: 'busy' }
    }

    const controller = new AbortController()
    probe = controller
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)])
    const probeFetch: StreamFetch = (url, init) => {
      signal.throwIfAborted()
      return fetch(url, { ...init, signal })
    }

    try {
      const { data, offline } = await episodes(args.titleId)
      if (offline) {
        return { status: 'offline' }
      }
      const candidates = episodeCandidates(data.dubs.filter(({ name }) => name === args.dub), args)
      for (const { playerId, episode } of candidates) {
        if (signal.aborted || !isOnline()) {
          break
        }
        try {
          const internal = await resolveInternal(playerId, episode.iframeUrl, args.dub, probeFetch)
          signal.throwIfAborted()
          const quality = rememberQuality(args, internal)
          if (quality) {
            return { status: 'found', quality }
          }
        } catch {
          // Если хостинг-плеер не отдал высоту, пробуем следующий у той же озвучки.
        }
      }
    } finally {
      probe = null
    }
    if (controller.signal.aborted) {
      return { status: 'busy' }
    }
    return { status: isOnline() ? 'unavailable' : 'offline' }
  }

  async function closeProxy(): Promise<boolean> {
    const current = proxy
    proxy = null
    if (!current) {
      return false
    }
    await current.stop()
    return true
  }

  async function finishPreparation(id: string, activate: boolean): Promise<boolean> {
    if (preparation?.id !== id) return false
    const { proxy: candidate, controller } = preparation
    preparation = null
    if (!activate || !candidate) {
      generation += 1
      controller.abort()
      await candidate?.stop()
      return !activate
    }
    const previous = proxy
    proxy = candidate
    await previous?.stop()
    return true
  }

  async function open(internal: InternalStream, args: StreamResolveArgs, ticket: number): Promise<ResolvedStream> {
    if (ticket !== generation) {
      throw new Error('Сессия просмотра закрыта')
    }
    const session = createStreamProxy({ fetch })
    await session.start()
    if (ticket !== generation) {
      // Плеер закрыли, пока шёл резолв: не оставляем висящий порт.
      await session.stop()
      throw new Error('Сессия просмотра закрыта')
    }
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

      const result: ResolvedStream = {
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
      if (args.preparationId && preparation?.id === args.preparationId) {
        preparation.proxy = session
      } else {
        const previous = proxy
        proxy = session
        await previous?.stop()
      }
      return result
    } catch (error) {
      await session.stop()
      throw error
    }
  }

  return {
    dubQuality,
    finishPreparation,
    resolve: async (args) => {
      const ticket = generation + 1
      generation = ticket
      resolving = ticket
      probe?.abort()
      const previous = preparation
      const controller = args.preparationId ? new AbortController() : null
      preparation = args.preparationId && controller ? { id: args.preparationId, proxy: null, controller } : null
      previous?.controller.abort()
      const signal = controller && AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)])
      const resolveFetch: StreamFetch = signal ? (url, init) => fetch(url, { ...init, signal }) : fetch
      try {
        await previous?.proxy?.stop()
        const { data } = await episodes(args.titleId)
        const dubs = args.preparationId ? data.dubs.filter(({ name }) => name === args.dub) : data.dubs
        const candidates = episodeCandidates(dubs, args)
        const tried: { playerId: number; player: string; reason: string }[] = []

        for (const candidate of candidates) {
          if (ticket !== generation || signal?.aborted) {
            break
          }
          try {
            const internal = await resolveInternal(
              candidate.playerId,
              candidate.episode.iframeUrl,
              candidate.dub,
              resolveFetch
            )
            signal?.throwIfAborted()
            internal.durationHint = candidate.episode.duration > 0 ? candidate.episode.duration : null
            const stream = await open(internal, args, ticket)
            rememberQuality(args, internal)
            return stream
          } catch (error) {
            tried.push({
              playerId: candidate.playerId,
              player: candidate.player,
              reason: error instanceof Error ? error.message : 'Не удалось получить поток'
            })
          }
        }

        return { ok: false, reason: 'stream_unsupported', tried }
      } finally {
        if (resolving === ticket) {
          resolving = null
        }
      }
    },

    close: async () => {
      generation += 1
      const pending = preparation
      preparation = null
      pending?.controller.abort()
      const [closed] = await Promise.all([closeProxy(), pending?.proxy?.stop()])
      return closed || Boolean(pending)
    },

    dispose: async () => {
      generation += 1
      probe?.abort()
      qualityCache.clear()
      const pending = preparation
      preparation = null
      pending?.controller.abort()
      await Promise.all([closeProxy(), pending?.proxy?.stop()])
    }
  }
}
