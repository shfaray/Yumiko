import { and, desc, eq } from 'drizzle-orm'
import type { HistoryEntry } from '../../shared/domain'
import type { YumikoDatabase } from './index'
import { progress, titles, watchHistory } from './schema'
import { toTitleSummary } from './title-mapper'

export interface HistoryRepository {
  list: (limit?: number) => HistoryEntry[]
  remove: (titleId: number, episodeNumber: number) => boolean
}

export function createHistoryRepository(db: YumikoDatabase): HistoryRepository {
  return {
    list: (limit = 100) => {
      const rows = db
        .select({ item: watchHistory, title: titles, lastDub: progress.lastDub, lastPlayerId: progress.lastPlayerId })
        .from(watchHistory)
        .innerJoin(titles, eq(watchHistory.titleId, titles.id))
        .leftJoin(progress, and(eq(watchHistory.titleId, progress.titleId), eq(watchHistory.episodeNumber, progress.episodeNumber)))
        .orderBy(desc(watchHistory.watchedAt))
        .limit(limit)
        .all()

      return rows.map((row) => ({
        titleId: row.item.titleId,
        episodeNumber: row.item.episodeNumber,
        positionSeconds: row.item.positionSeconds,
        lastDub: row.lastDub,
        lastPlayerId: row.lastPlayerId,
        watchedAt: row.item.watchedAt,
        title: toTitleSummary(row.title)
      }))
    },

    remove: (titleId, episodeNumber) => {
      db.delete(watchHistory)
        .where(and(eq(watchHistory.titleId, titleId), eq(watchHistory.episodeNumber, episodeNumber)))
        .run()
      return true
    }
  }
}
