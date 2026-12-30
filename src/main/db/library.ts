import { desc, eq } from 'drizzle-orm'
import type { LibraryEntry, LibraryStatus } from '../../shared/domain'
import { AppFailure } from '../errors'
import type { YumikoDatabase } from './index'
import { libraryEntries, titles } from './schema'
import { toTitleSummary } from './title-mapper'

export interface LibraryRepository {
  list: (status?: LibraryStatus) => LibraryEntry[]
  setStatus: (titleId: number, status: LibraryStatus | null) => LibraryEntry | null
  markWatchingIfPresent: (titleId: number) => void
}

export function createLibraryRepository(db: YumikoDatabase): LibraryRepository {
  const now = (): number => Math.floor(Date.now() / 1000)

  function getEntry(titleId: number): LibraryEntry | null {
    const row = db
      .select({ entry: libraryEntries, title: titles })
      .from(libraryEntries)
      .innerJoin(titles, eq(libraryEntries.titleId, titles.id))
      .where(eq(libraryEntries.titleId, titleId))
      .get()

    if (!row) {
      return null
    }

    return {
      titleId: row.entry.titleId,
      status: row.entry.status as LibraryStatus,
      createdAt: row.entry.createdAt,
      updatedAt: row.entry.updatedAt,
      title: toTitleSummary(row.title)
    }
  }

  return {
    list: (status) => {
      const rows = db
        .select({ entry: libraryEntries, title: titles })
        .from(libraryEntries)
        .innerJoin(titles, eq(libraryEntries.titleId, titles.id))
        .orderBy(desc(libraryEntries.updatedAt))
        .all()

      return rows
        .filter((row) => (status ? row.entry.status === status : true))
        .map((row) => ({
          titleId: row.entry.titleId,
          status: row.entry.status as LibraryStatus,
          createdAt: row.entry.createdAt,
          updatedAt: row.entry.updatedAt,
          title: toTitleSummary(row.title)
        }))
    },

    setStatus: (titleId, status) => {
      const title = db.select({ id: titles.id }).from(titles).where(eq(titles.id, titleId)).get()
      if (!title) {
        throw new AppFailure('not_found', 'Тайтл ещё не загружен — откройте его страницу')
      }

      if (status === null) {
        db.delete(libraryEntries).where(eq(libraryEntries.titleId, titleId)).run()
        return null
      }

      const timestamp = now()
      db.insert(libraryEntries)
        .values({ titleId, status, createdAt: timestamp, updatedAt: timestamp })
        .onConflictDoUpdate({ target: libraryEntries.titleId, set: { status, updatedAt: timestamp } })
        .run()

      return getEntry(titleId)
    },

    markWatchingIfPresent: (titleId) => {
      db.update(libraryEntries)
        .set({ status: 'watching', updatedAt: now() })
        .where(eq(libraryEntries.titleId, titleId))
        .run()
    }
  }
}
