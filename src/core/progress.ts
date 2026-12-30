import { COMPLETION_THRESHOLD, type LibraryStatus } from '../shared/domain'

/** Чистые правила прогресса и библиотеки (docs/spec/data-model.md). */

export interface ProgressCandidate {
  titleId: number
  episodeNumber: number
  positionSeconds: number
  durationSeconds: number
  completed: boolean
  updatedAt: number
}

export function isCompleted(positionSeconds: number, durationSeconds: number): boolean {
  if (durationSeconds <= 0) {
    return false
  }
  return positionSeconds / durationSeconds >= COMPLETION_THRESHOLD
}

/**
 * «Продолжить смотреть» — до `limit` карточек, по одной на тайтл: последний
 * незавершённый эпизод с ненулевой позицией, свежие сверху.
 */
export function selectContinueWatching<T extends ProgressCandidate>(candidates: T[], limit = 10): T[] {
  const latestByTitle = new Map<number, T>()

  for (const candidate of candidates) {
    if (candidate.completed || candidate.positionSeconds <= 0) {
      continue
    }
    const current = latestByTitle.get(candidate.titleId)
    if (!current || candidate.updatedAt > current.updatedAt) {
      latestByTitle.set(candidate.titleId, candidate)
    }
  }

  return [...latestByTitle.values()].sort((left, right) => right.updatedAt - left.updatedAt).slice(0, limit)
}

/** Старт эпизода переводит в `watching`, но только если запись уже есть. */
export function nextLibraryStatus(current: LibraryStatus | null): LibraryStatus | null {
  return current ? 'watching' : null
}
