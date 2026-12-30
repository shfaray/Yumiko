import type { TitleSummary } from '../../shared/domain'
import type { titles } from './schema'

type TitleRow = typeof titles.$inferSelect

function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T
  } catch {
    return fallback
  }
}

/** Снимок тайтла из SQLite → карточка домена для библиотеки и истории. */
export function toTitleSummary(row: TitleRow): TitleSummary {
  const ratings = parseJson<{ average?: number | null }>(row.ratingsJson, {})
  return {
    id: row.id,
    url: String(row.id),
    title: row.title,
    description: row.description,
    year: row.year,
    type: row.type,
    typeLabel: row.type,
    status: row.status,
    statusLabel: null,
    rating: ratings.average ?? null,
    episodes: row.episodesTotal > 0 ? row.episodesTotal : null,
    poster: {
      small: row.posterSmall,
      medium: row.posterMedium,
      big: row.posterBig,
      huge: row.posterHuge,
      fullsize: row.posterBig
    }
  }
}
