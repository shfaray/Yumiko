import { readFileSync } from 'node:fs'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseTitle } from '../../core/source/map'
import { createTitlesRepository } from '../source/titles'
import { openDatabase, type DatabaseHandle } from './index'
import { createLibraryRepository } from './library'
import { createProgressRepository } from './progress'
import { createHistoryRepository } from './history'

let workdir: string | null = null
let handle: DatabaseHandle | null = null
let library: ReturnType<typeof createLibraryRepository>
let progress: ReturnType<typeof createProgressRepository>
let history: ReturnType<typeof createHistoryRepository>

const TITLE_ID = 10468
const TITLE = parseTitle(JSON.parse(readFileSync(join(import.meta.dirname, '../../core/source/fixtures/title.json'), 'utf8')))

beforeEach(() => {
  workdir = mkdtempSync(join(tmpdir(), 'yumiko-library-'))
  handle = openDatabase({ filePath: join(workdir, 'test.db'), migrationsFolder: join(import.meta.dirname, '../../../drizzle') })
  createTitlesRepository(handle.db).save(TITLE)
  library = createLibraryRepository(handle.db)
  progress = createProgressRepository(handle.db, { onEpisodeStarted: library.markWatchingIfPresent })
  history = createHistoryRepository(handle.db)
})

afterEach(() => {
  handle?.close()
  handle = null
  if (workdir) {
    rmSync(workdir, { recursive: true, force: true })
    workdir = null
  }
})

describe('библиотека', () => {
  it('добавляет запись со снимком тайтла и меняет статус', () => {
    const entry = library.setStatus(TITLE_ID, 'planned')
    expect(entry).toMatchObject({ titleId: TITLE_ID, status: 'planned' })
    expect(entry?.title.title).toBe('О моём перерождении в меч 2')

    const updated = library.setStatus(TITLE_ID, 'completed')
    expect(updated?.status).toBe('completed')
    expect(library.list('completed')).toHaveLength(1)
    expect(library.list('planned')).toHaveLength(0)
  })

  it('удаление записи не трогает прогресс и историю', () => {
    library.setStatus(TITLE_ID, 'watching')
    progress.save({ titleId: TITLE_ID, episodeNumber: 1, positionSeconds: 300, durationSeconds: 1440 })

    expect(library.setStatus(TITLE_ID, null)).toBeNull()
    expect(library.list()).toHaveLength(0)
    expect(progress.get(TITLE_ID, 1)).not.toBeNull()
    expect(history.list()).toHaveLength(1)
  })
})

describe('прогресс и история', () => {
  it('сохраняет позицию и строит одну строку истории', () => {
    progress.save({ titleId: TITLE_ID, episodeNumber: 2, positionSeconds: 100, durationSeconds: 1440, dub: 'Озвучка AniLibria', playerId: 4 })
    progress.save({ titleId: TITLE_ID, episodeNumber: 2, positionSeconds: 200, durationSeconds: 1440 })

    expect(progress.get(TITLE_ID, 2)).toMatchObject({ positionSeconds: 200, completed: false, lastDub: 'Озвучка AniLibria' })
    expect(history.list()).toHaveLength(1)
    expect(history.list()[0]).toMatchObject({ episodeNumber: 2, positionSeconds: 200 })
  })

  it('старт эпизода переводит существующую запись в watching, но не создаёт новую', () => {
    progress.save({ titleId: TITLE_ID, episodeNumber: 1, positionSeconds: 10, durationSeconds: 1440 })
    expect(library.list()).toHaveLength(0)

    library.setStatus(TITLE_ID, 'planned')
    progress.save({ titleId: TITLE_ID, episodeNumber: 2, positionSeconds: 10, durationSeconds: 1440 })
    expect(library.list()[0]?.status).toBe('watching')
  })

  it('завершённость с 85% и исключение из «продолжить»', () => {
    progress.save({ titleId: TITLE_ID, episodeNumber: 1, positionSeconds: 1000, durationSeconds: 1440 })
    progress.save({ titleId: TITLE_ID, episodeNumber: 2, positionSeconds: 1300, durationSeconds: 1440 })

    expect(progress.get(TITLE_ID, 1)?.completed).toBe(false)
    expect(progress.get(TITLE_ID, 2)?.completed).toBe(true)

    const items = progress.continueWatching()
    expect(items).toHaveLength(1)
    expect(items[0]?.episodeNumber).toBe(1)
    expect(items[0]?.title.id).toBe(TITLE_ID)
  })

  it('история удаляется по эпизоду', () => {
    progress.save({ titleId: TITLE_ID, episodeNumber: 1, positionSeconds: 10, durationSeconds: 100 })
    progress.save({ titleId: TITLE_ID, episodeNumber: 2, positionSeconds: 10, durationSeconds: 100 })

    expect(history.remove(TITLE_ID, 1)).toBe(true)
    expect(history.list().map((item) => item.episodeNumber)).toEqual([2])
  })

  it('неизвестный тайтл не сохраняется', () => {
    expect(() =>
      progress.save({ titleId: 999999, episodeNumber: 1, positionSeconds: 10, durationSeconds: 100 })
    ).toThrow('Тайтл ещё не загружен')
  })
})
