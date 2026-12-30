import { and, desc, eq } from 'drizzle-orm'
import type { ContinueEntry, ProgressEntry, ProgressSaveArgs } from '../../shared/domain'
import { isCompleted, selectContinueWatching } from '../../core/progress'
import { AppFailure } from '../errors'
import type { YumikoDatabase } from './index'
import { progress, titles, watchHistory } from './schema'
import { toTitleSummary } from './title-mapper'

export interface ProgressRepository {
  save: (args: ProgressSaveArgs) => ProgressEntry
  get: (titleId: number, episodeNumber: number) => ProgressEntry | null
  continueWatching: (limit?: number) => ContinueEntry[]
}

function toEntry(row: typeof progress.$inferSelect): ProgressEntry {
  return {
    titleId: row.titleId,
    episodeNumber: row.episodeNumber,
    positionSeconds: row.positionSeconds,
    durationSeconds: row.durationSeconds,
    completed: row.completed,
    lastDub: row.lastDub,
    lastPlayerId: row.lastPlayerId,
    updatedAt: row.updatedAt
  }
}

export function createProgressRepository(
  db: YumikoDatabase,
  hooks: { onEpisodeStarted: (titleId: number) => void }
): ProgressRepository {
  const now = (): number => Math.floor(Date.now() / 1000)

  return {
    save: (args) => {
      const title = db.select({ id: titles.id }).from(titles).where(eq(titles.id, args.titleId)).get()
      if (!title) {
        throw new AppFailure('not_found', 'Тайтл ещё не загружен — откройте его страницу')
      }

      const timestamp = now()
      const completed = isCompleted(args.positionSeconds, args.durationSeconds)
      const existing = db
        .select()
        .from(progress)
        .where(and(eq(progress.titleId, args.titleId), eq(progress.episodeNumber, args.episodeNumber)))
        .get()
      const values = {
        titleId: args.titleId,
        episodeNumber: args.episodeNumber,
        positionSeconds: args.positionSeconds,
        durationSeconds: args.durationSeconds,
        completed,
        lastDub: args.dub ?? existing?.lastDub ?? null,
        lastPlayerId: args.playerId ?? existing?.lastPlayerId ?? null,
        updatedAt: timestamp
      }

      db.insert(progress)
        .values(values)
        .onConflictDoUpdate({
          target: [progress.titleId, progress.episodeNumber],
          set: {
            positionSeconds: values.positionSeconds,
            durationSeconds: values.durationSeconds,
            completed: values.completed,
            lastDub: values.lastDub,
            lastPlayerId: values.lastPlayerId,
            updatedAt: values.updatedAt
          }
        })
        .run()

      db.insert(watchHistory)
        .values({
          titleId: args.titleId,
          episodeNumber: args.episodeNumber,
          positionSeconds: args.positionSeconds,
          watchedAt: timestamp
        })
        .onConflictDoUpdate({
          target: [watchHistory.titleId, watchHistory.episodeNumber],
          set: { positionSeconds: args.positionSeconds, watchedAt: timestamp }
        })
        .run()

      hooks.onEpisodeStarted(args.titleId)

      const saved = db
        .select()
        .from(progress)
        .where(and(eq(progress.titleId, args.titleId), eq(progress.episodeNumber, args.episodeNumber)))
        .get()

      if (!saved) {
        throw new AppFailure('storage_failed', 'Не удалось сохранить позицию')
      }
      return toEntry(saved)
    },

    get: (titleId, episodeNumber) => {
      const row = db
        .select()
        .from(progress)
        .where(and(eq(progress.titleId, titleId), eq(progress.episodeNumber, episodeNumber)))
        .get()
      return row ? toEntry(row) : null
    },

    continueWatching: (limit = 10) => {
      const rows = db
        .select({ item: progress, title: titles })
        .from(progress)
        .innerJoin(titles, eq(progress.titleId, titles.id))
        .where(eq(progress.completed, false))
        .orderBy(desc(progress.updatedAt))
        .all()

      const selected = selectContinueWatching(
        rows.map((row) => ({
          titleId: row.item.titleId,
          episodeNumber: row.item.episodeNumber,
          positionSeconds: row.item.positionSeconds,
          durationSeconds: row.item.durationSeconds,
          completed: row.item.completed,
          updatedAt: row.item.updatedAt,
          lastDub: row.item.lastDub,
          title: toTitleSummary(row.title)
        })),
        limit
      )

      return selected.map((row) => ({
        titleId: row.titleId,
        episodeNumber: row.episodeNumber,
        positionSeconds: row.positionSeconds,
        durationSeconds: row.durationSeconds,
        updatedAt: row.updatedAt,
        lastDub: row.lastDub,
        title: row.title
      }))
    }
  }
}
