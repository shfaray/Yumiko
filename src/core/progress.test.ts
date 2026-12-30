import { describe, expect, it } from 'vitest'
import { isCompleted, nextLibraryStatus, selectContinueWatching } from './progress'

function candidate(overrides: Partial<Parameters<typeof selectContinueWatching>[0][number]> & { titleId: number }): {
  titleId: number
  episodeNumber: number
  positionSeconds: number
  durationSeconds: number
  completed: boolean
  updatedAt: number
} {
  return {
    episodeNumber: 1,
    positionSeconds: 100,
    durationSeconds: 1000,
    completed: false,
    updatedAt: 1000,
    ...overrides
  }
}

describe('прогресс', () => {
  it('завершённость — 85% длительности', () => {
    expect(isCompleted(849, 1000)).toBe(false)
    expect(isCompleted(850, 1000)).toBe(true)
    expect(isCompleted(0, 0)).toBe(false)
    expect(isCompleted(100, 0)).toBe(false)
  })

  it('продолжение: одна карточка на тайтл, последняя позиция, свежие сверху', () => {
    const rows = [
      candidate({ titleId: 1, episodeNumber: 2, updatedAt: 3000 }),
      candidate({ titleId: 1, episodeNumber: 1, updatedAt: 1000 }),
      candidate({ titleId: 2, episodeNumber: 5, updatedAt: 2000 }),
      candidate({ titleId: 3, episodeNumber: 1, completed: true, updatedAt: 4000 }),
      candidate({ titleId: 4, episodeNumber: 1, positionSeconds: 0, updatedAt: 5000 })
    ]

    const result = selectContinueWatching(rows)

    expect(result.map((row) => [row.titleId, row.episodeNumber])).toEqual([
      [1, 2],
      [2, 5]
    ])
  })

  it('продолжение ограничено десятью карточками', () => {
    const rows = Array.from({ length: 15 }, (_, index) =>
      candidate({ titleId: index + 1, updatedAt: 1000 + index })
    )
    expect(selectContinueWatching(rows)).toHaveLength(10)
  })

  it('автопереход в watching не создаёт запись', () => {
    expect(nextLibraryStatus(null)).toBeNull()
    expect(nextLibraryStatus('planned')).toBe('watching')
    expect(nextLibraryStatus('dropped')).toBe('watching')
  })
})
