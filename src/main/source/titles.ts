import { eq } from 'drizzle-orm'
import type { TitleDetails } from '../../shared/domain'
import type { YumikoDatabase } from '../db'
import { titles } from '../db/schema'

/** Снимок тайтла для библиотеки и истории; обновляется при открытии страницы. */
export function createTitlesRepository(db: YumikoDatabase) {
  return {
    save: (title: TitleDetails): void => {
      const now = Math.floor(Date.now() / 1000)
      const latinTitle = title.otherTitles.find((entry) => /^[\p{Script=Latin}\d\s:!?',.-]+$/u.test(entry))
      const values = {
        id: title.id,
        title: title.title,
        titleEn: latinTitle ?? null,
        titleOrig: title.otherTitles[0] ?? null,
        year: title.year,
        type: title.type,
        status: title.status,
        description: title.description,
        episodesTotal: title.episodes.count,
        posterSmall: title.poster.small,
        posterMedium: title.poster.medium,
        posterBig: title.poster.big,
        posterHuge: title.poster.huge,
        ratingsJson: JSON.stringify(title.rating),
        genresJson: JSON.stringify(title.genres),
        updatedAt: now
      }

      db.insert(titles)
        .values(values)
        .onConflictDoUpdate({
          target: titles.id,
          set: {
            title: values.title,
            titleEn: values.titleEn,
            titleOrig: values.titleOrig,
            year: values.year,
            type: values.type,
            status: values.status,
            description: values.description,
            episodesTotal: values.episodesTotal,
            posterSmall: values.posterSmall,
            posterMedium: values.posterMedium,
            posterBig: values.posterBig,
            posterHuge: values.posterHuge,
            ratingsJson: values.ratingsJson,
            genresJson: values.genresJson,
            updatedAt: values.updatedAt
          }
        })
        .run()
    },
    get: (id: number) => db.select().from(titles).where(eq(titles.id, id)).get() ?? null
  }
}
