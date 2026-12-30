import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SourceChangedError } from './errors'
import { parseAnimeList, parseCatalogPage, parseGenres, parseHome, parseTitle, parseVideos } from './map'

const FIXTURES = join(import.meta.dirname, 'fixtures')

function fixture(name: string): unknown {
  return JSON.parse(readFileSync(join(FIXTURES, name), 'utf8'))
}

describe('маппинг API', () => {
  it('главная: hero, новинки, новые эпизоды, онгоинги', () => {
    const home = parseHome(fixture('feed.json'))

    expect(home.hero).toHaveLength(2)
    expect(home.hero[0]?.title).toBeTruthy()
    expect(home.hero[0]?.poster.medium).toMatch(/^https:\/\/static\.yani\.tv\//)

    expect(home.newTitles).toHaveLength(2)
    expect(home.newTitles[0]?.year).toBeNull()
    expect(home.newTitles[0]?.type).toBeNull()

    expect(home.newEpisodes).toHaveLength(2)
    expect(home.newEpisodes[0]?.videoId).toBeGreaterThan(0)
    expect(home.newEpisodes[0]?.episodeTitle).toBeTruthy()
    expect(home.newEpisodes[0]?.dub).toBeTruthy()

    expect(home.ongoing).toHaveLength(2)
    expect(home.ongoing[0]?.count).toBeGreaterThan(0)
  })

  it('каталог: список тайтлов и признак следующей страницы', () => {
    const items = parseAnimeList(fixture('anime-list.json'))
    expect(items).toHaveLength(3)
    expect(items[0]).toMatchObject({ id: 10818, year: 2005, type: 'ona' })
    expect(items[0]?.rating).toBeCloseTo(9.4, 1)

    const page = parseCatalogPage(fixture('anime-list.json'), 0, 3)
    expect(page.hasMore).toBe(true)
    expect(parseCatalogPage(fixture('anime-list.json'), 0, 30).hasMore).toBe(false)
  })

  it('тайтл: метаданные, жанры, франшиза', () => {
    const title = parseTitle(fixture('title.json'))

    expect(title.id).toBe(10468)
    expect(title.title).toBe('О моём перерождении в меч 2')
    expect(title.status).toBe('released')
    expect(title.episodes).toMatchObject({ count: 12, aired: 12 })
    expect(title.genres.map((genre) => genre.title)).toContain('Фэнтези')
    expect(title.rating.average).toBeGreaterThan(0)
    expect(title.viewingOrder[0]?.index).toBeLessThanOrEqual(title.viewingOrder[1]?.index ?? 0)
    expect(title.poster.fullsize).toMatch(/^https:\/\//)
  })

  it('эпизоды: озвучки, плееры, сортировка по номеру', () => {
    const episodes = parseVideos(fixture('videos.json'))

    expect(episodes.dubs.map((dub) => dub.name).sort()).toEqual(['Озвучка AniLibria', 'Озвучка Flowers Media'])
    const players = episodes.dubs[0]?.players.map((player) => player.id) ?? []
    expect(players).toEqual([...players].sort((left, right) => {
      const order = [4, 3, 2, 1, 12]
      return order.indexOf(left) - order.indexOf(right)
    }))

    const numbers = episodes.dubs[0]?.players[0]?.episodes.map((episode) => Number(episode.number)) ?? []
    expect(numbers).toEqual([...numbers].sort((left, right) => left - right))
    expect(episodes.dubs[0]?.players[0]?.episodes[0]?.iframeUrl).toMatch(/^https:\/\//)
  })

  it('жанры и типы', () => {
    const genres = parseGenres(fixture('genres.json'), fixture('types.json'))

    expect(genres.genres.length).toBeGreaterThan(10)
    expect(genres.groups).toHaveLength(3)
    expect(genres.types[0]).toMatchObject({ alias: 'tv', shortname: 'ТВ' })
    expect(genres.types[0]?.count).toBeGreaterThan(0)
  })

  it('несовпадение формы — источник изменился, а не пустой ответ', () => {
    expect(() => parseHome({ response: {} })).toThrow(SourceChangedError)
    expect(() => parseAnimeList({ response: { nope: true } })).toThrow(SourceChangedError)
    expect(() => parseVideos({ response: [{}] })).toThrow(SourceChangedError)
  })
})
