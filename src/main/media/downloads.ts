import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { readdir, rm, statfs } from 'node:fs/promises'
import { join } from 'node:path'
import { and, asc, eq, sql } from 'drizzle-orm'
import type { ResolvedStream, StreamResolveArgs } from '../../shared/domain'
import { downloadIdSchema, type DownloadAction, type DownloadArgs, type DownloadEntry, type DownloadList, type DownloadOptions, type DownloadTarget } from '../../shared/downloads'
import { qualitySchema } from '../../shared/settings'
import type { YumikoDatabase } from '../db'
import { downloads } from '../db/schema'
import { AppFailure } from '../errors'
import type { SourceClient } from '../source/client'
import { downloadHls, loadDownloadPlaylist, unsupportedDownload } from './download-hls'
import type { StreamFetch } from './http'
import { episodeCandidates, PLAYER_ORDER, resolveInternal } from './resolve'
import { parseMasterPlaylist } from '../../core/stream/hls'

type Row = typeof downloads.$inferSelect

export function createDownloads({ db, root, source, fetch, isOnline, reveal, onChanged = () => undefined }: {
  db: YumikoDatabase
  root: string
  source: Pick<SourceClient, 'episodes' | 'title'>
  fetch: StreamFetch
  isOnline: () => boolean
  reveal: (path: string) => void
  onChanged?: () => void
}) {
  mkdirSync(root, { recursive: true })
  const now = (): number => Math.floor(Date.now() / 1000)
  const path = (id: string): string => join(root, `${id}.mp4`)
  const partial = (id: string): string => join(root, `.part-${id}`)
  const get = (id: string): Row | undefined => db.select().from(downloads).where(eq(downloads.id, id)).get()
  const listRows = (): Row[] => db.select().from(downloads).orderBy(asc(downloads.createdAt), sql`rowid`).all()
  const update = (id: string, patch: Partial<Row>): void => {
    db.update(downloads).set({ ...patch, updatedAt: now() }).where(eq(downloads.id, id)).run()
    onChanged()
  }
  let active: { id: string; controller: AbortController; job: Promise<void>; bytesPerSecond: number | null } | undefined
  const entry = ({ updatedAt: _updatedAt, ...row }: Row): DownloadEntry => ({
    ...row,
    playerId: row.playerId ?? undefined,
    bytesPerSecond: row.state === 'running' && active?.id === row.id ? active.bytesPerSecond : null
  })
  let stopped = false
  const removing = new Set<string>()

  db.update(downloads).set({ state: 'paused' }).where(eq(downloads.state, 'running')).run()
  for (const row of listRows()) {
    if (row.state === 'done' && !existsSync(path(row.id))) {
      update(row.id, { state: 'failed', errorCode: 'storage_failed', bytesDone: 0 })
    }
  }
  const cleanup = readdir(root).then(async (names) => {
    for (const name of names) {
      const id = /^\.part-(.+)$/.exec(name)?.[1]
      if (!stopped && id && downloadIdSchema.safeParse(id).success && !get(id)) {
        await rm(partial(id), { recursive: true, force: true })
      }
    }
  }).catch(() => undefined)

  async function inspect(target: DownloadTarget, quality?: DownloadArgs['quality'], signal?: AbortSignal) {
    const result = await source.episodes(target.titleId)
    if (!isOnline()) {
      throw new AppFailure('offline', 'Нет сети')
    }
    const candidates = episodeCandidates(result.data.dubs.filter(({ name }) => name === target.dub), {
      ...target, playerId: PLAYER_ORDER.some((id) => id === target.playerId) ? target.playerId : undefined
    })
    let failure: AppFailure | undefined
    const request: StreamFetch = async (url, init) => {
      signal?.throwIfAborted()
      const timeout = AbortSignal.timeout(15_000)
      return fetch(url, { ...init, signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
    }
    for (const candidate of candidates) {
      signal?.throwIfAborted()
      try {
        const stream = await resolveInternal(candidate.playerId, candidate.episode.iframeUrl, target.dub, request)
        if (stream.master) {
          const master = await request(stream.master.url, { headers: stream.master.headers })
          if (master.status === 403 || master.status === 404) {
            throw new AppFailure('stream_expired', 'Ссылка на поток устарела')
          }
          if (master.status !== 200) {
            throw new AppFailure('source_unavailable', 'Плейлист недоступен')
          }
          if (parseMasterPlaylist(await master.text(), stream.master.url).renditions.some(({ type, uri }) => type === 'AUDIO' && uri)) {
            throw unsupportedDownload()
          }
        }
        const variants = stream.variants.filter(({ height }) => qualitySchema.safeParse(`${height}p`).success)
        const options: DownloadOptions = variants.flatMap((variant) => {
          const parsed = qualitySchema.safeParse(`${variant.height}p`)
          if (!parsed.success) return []
          const bytes = variant.bandwidth && candidate.episode.duration > 0
            ? Math.round(variant.bandwidth * candidate.episode.duration / 8) : null
          return [{ quality: parsed.data, bytes }]
        }).filter((option, index, all) => all.findIndex((item) => item.quality === option.quality) === index)
        for (const variant of variants) {
          if (quality && `${variant.height}p` !== quality) continue
          try {
            const playlist = await loadDownloadPlaylist(request, variant, signal)
            return { variant, playlist, options, playerId: candidate.playerId }
          } catch (error) {
            signal?.throwIfAborted()
            if (error instanceof AppFailure) failure = error
          }
        }
      } catch (error) {
        signal?.throwIfAborted()
        if (error instanceof AppFailure) failure = error
      }
    }
    throw failure ?? unsupportedDownload()
  }

  async function run(row: Row, signal: AbortSignal): Promise<void> {
    try {
      for (let attempt = 0; ; attempt += 1) {
        try {
          const { variant, playlist, options, playerId } = await inspect(entry(row), row.quality, signal)
          signal.throwIfAborted()
          const bytesTotal = options.find(({ quality }) => quality === row.quality)?.bytes ?? row.bytesTotal
          update(row.id, { bytesTotal })
          let lastUpdate = 0
          let lastBytes = 0
          const size = await downloadHls({ fetch, variant, playlist, partDir: partial(row.id), output: path(row.id), signal,
            onProgress: (bytesDone, segmentsDone, segmentsTotal) => {
              const timestamp = Date.now()
              if (!signal.aborted && (segmentsDone === segmentsTotal || timestamp - lastUpdate >= 500)) {
                if (lastUpdate && timestamp > lastUpdate && active?.id === row.id) {
                  active.bytesPerSecond = Math.max(0, (bytesDone - lastBytes) * 1000 / (timestamp - lastUpdate))
                }
                lastUpdate = timestamp
                lastBytes = bytesDone
                update(row.id, { bytesDone, segmentsDone, segmentsTotal })
              }
            }
          })
          signal.throwIfAborted()
          update(row.id, { state: 'done', playerId, bytesDone: size, bytesTotal: size })
          await rm(partial(row.id), { recursive: true, force: true }).catch(() => undefined)
          return
        } catch (error) {
          if (attempt === 0 && !signal.aborted && error instanceof AppFailure && error.code === 'stream_expired') continue
          throw error
        }
      }
    } catch (error) {
      if (!signal.aborted) {
        const errorCode = !isOnline() ? 'offline' : error instanceof AppFailure ? error.code :
          error instanceof Error && 'code' in error ? 'storage_failed' : 'source_unavailable'
        update(row.id, { state: 'failed', errorCode })
      }
    } finally {
      await rm(`${path(row.id)}.tmp`, { force: true }).catch(() => undefined)
    }
  }

  function pump(): void {
    if (stopped || active || !isOnline()) return
    const row = listRows().find(({ state }) => state === 'queued')
    if (!row) return
    update(row.id, { state: 'running', errorCode: null })
    const controller = new AbortController()
    const job = run(row, controller.signal).finally(() => {
      active = undefined
      pump()
    })
    active = { id: row.id, controller, job, bytesPerSecond: null }
  }

  const timer = setInterval(pump, 2500)
  timer.unref()
  void cleanup.then(pump)

  return {
    async list(): Promise<DownloadList> {
      const entries = listRows().map(entry)
      const freeBytes = await statfs(root).then(({ bavail, bsize }) => bavail * bsize).catch(() => null)
      return { entries, freeBytes, offline: !isOnline() }
    },
    async options(target: DownloadTarget): Promise<DownloadOptions> {
      if (!isOnline()) return qualitySchema.options.map((quality) => ({ quality, bytes: null }))
      return (await inspect(target)).options
    },
    async enqueue(args: DownloadArgs): Promise<DownloadEntry> {
      const find = () => db.select().from(downloads).where(and(eq(downloads.titleId, args.titleId),
        eq(downloads.episodeNumber, args.episodeNumber), eq(downloads.dub, args.dub), eq(downloads.quality, args.quality))).get()
      const existing = find()
      if (existing) return entry(existing)
      const inspection = isOnline() ? await inspect(args, args.quality) : null
      const bytesTotal = inspection?.options.find(({ quality }) => quality === args.quality)?.bytes ?? null
      if (bytesTotal) {
        const freeBytes = await statfs(root).then(({ bavail, bsize }) => bavail * bsize).catch(() => null)
        if (freeBytes !== null && freeBytes < bytesTotal * 2) {
          throw new AppFailure('storage_failed', `Недостаточно места для загрузки: нужно около ${Math.ceil(bytesTotal * 2 / 1048576)} МБ`)
        }
      }
      const title = await source.title(args.titleId).then(({ data }) => data).catch(() => null)
      db.insert(downloads).values({ ...args, id: randomUUID(), title: title?.title ?? `Тайтл ${args.titleId}`,
        poster: title?.poster.small ?? null, state: 'queued', bytesTotal, createdAt: now(), updatedAt: now() }).onConflictDoNothing().run()
      onChanged()
      pump()
      return entry(find()!)
    },
    async action(id: string, action: DownloadAction): Promise<boolean> {
      if (removing.has(id)) return false
      const row = get(id)
      if (!row) return false
      if (action === 'reveal') {
        if (row.state !== 'done' || !existsSync(path(id))) return false
        reveal(path(id))
      } else if (action === 'resume') {
        if (row.state !== 'paused' && row.state !== 'failed') return false
        update(id, { state: 'queued', errorCode: null })
        pump()
      } else {
        if (action === 'pause' && row.state !== 'running' && row.state !== 'queued') return false
        const current = active?.id === id ? active : undefined
        if (action === 'remove') removing.add(id)
        update(id, { state: 'paused' })
        current?.controller.abort()
        await current?.job
        if (action === 'remove') {
          try {
            await rm(path(id), { force: true })
            await rm(partial(id), { recursive: true, force: true })
            db.delete(downloads).where(eq(downloads.id, id)).run()
            onChanged()
          } catch {
            update(id, { state: 'failed', errorCode: 'storage_failed' })
            throw new AppFailure('storage_failed', 'Не удалось удалить загрузку')
          } finally {
            removing.delete(id)
          }
        }
      }
      return true
    },
    localPath(id: string): string | null {
      if (!downloadIdSchema.safeParse(id).success || removing.has(id)) return null
      const row = get(id)
      return row?.state === 'done' ? path(id) : null
    },
    playback(args: StreamResolveArgs): ResolvedStream | null {
      if (!args.downloadId && isOnline()) return null
      const row = listRows().filter((row) => row.state === 'done' && row.titleId === args.titleId &&
        row.episodeNumber === args.episodeNumber && (!args.preparationId || row.dub === args.dub) &&
        (!args.downloadId || row.id === args.downloadId) && existsSync(path(row.id)))
        .sort((left, right) => Number(right.dub === args.dub) - Number(left.dub === args.dub))[0]
      if (!row) return { ok: false, reason: args.downloadId ? 'not_found' : 'offline', tried: [] }
      return {
        ok: true, id: row.id, playerId: row.playerId ?? 0, player: 'Загрузка', kind: 'mp4',
        url: `yumi-media://download/${row.id}`, urlKind: 'media', qualities: [], audio: [], subtitles: [],
        expiresAt: null, resolvedAt: Date.now(), durationHint: null, dub: row.dub
      }
    },
    stop(): void {
      stopped = true
      clearInterval(timer)
      active?.controller.abort()
    }
  }
}

export type DownloadsService = ReturnType<typeof createDownloads>
