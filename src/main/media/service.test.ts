import { describe, expect, it } from 'vitest'
import type { TitleEpisodes } from '../../shared/domain'
import { createStreamService } from './service'
import type { StreamFetch, StreamResponse } from './http'

function textResponse(body: string, status = 200, contentType = 'text/html'): StreamResponse {
  return {
    status,
    headers: { get: (name) => (name.toLowerCase() === 'content-type' ? contentType : null) },
    text: async () => body,
    arrayBuffer: async () => new ArrayBuffer(0)
  }
}

function encodeKodikSrc(url: string): string {
  return Array.from(btoa(url))
    .map((char) => {
      const code = char.charCodeAt(0)
      if (code >= 65 && code <= 90) return String.fromCharCode(((code - 65 - 18 + 26) % 26) + 65)
      if (code >= 97 && code <= 122) return String.fromCharCode(((code - 97 - 18 + 26) % 26) + 97)
      return char
    })
    .join('')
}

const iframe = 'https://kodikplayer.com/season/1/f6d42297e811dc4d18a7c03caf3e9e2a/720p'

const episodes: TitleEpisodes = {
  dubs: [
    {
      name: 'AniLibria',
      players: [
        {
          id: 4,
          name: 'Плеер Kodik',
          episodes: [
            { number: '1', videoId: 1, duration: 1400, opening: null, ending: null, iframeUrl: iframe }
          ]
        }
      ]
    }
  ]
}

const fakeFetch: StreamFetch = async (url) => {
  if (url === iframe) {
    return textResponse(
      [
        'var type = "seria";',
        'var videoId = "1675474";',
        'var urlParams = \'{"d":"ru.yummyani.me","d_sign":"s","pd":"kodikplayer.com","pd_sign":"s","ref":"https%3A%2F%2Fru.yummyani.me%2F","ref_sign":"s"}\';',
        '<a href="/seria/1675474/741193cf5fc9b7268d19921046d8209b">'
      ].join('\n')
    )
  }
  if (url === 'https://kodikplayer.com/ftor') {
    return textResponse(
      JSON.stringify({ links: { 720: [{ src: encodeKodikSrc('https://cdn/720.m3u8') }] } }),
      200,
      'application/json'
    )
  }
  if (url === 'https://cdn/720.m3u8') {
    return textResponse('#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nseg.ts\n', 200, 'application/vnd.apple.mpegurl')
  }
  return textResponse('', 404)
}

describe('сервис потока', () => {
  it('отдаёт локальный master и закрывает прокси', async () => {
    const service = createStreamService({ episodes: async () => ({ data: episodes }), fetch: fakeFetch })
    const result = await service.resolve({ titleId: 1, episodeNumber: 1 })

    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/s\/[a-f0-9]+\//)
    expect(result.qualities).toHaveLength(1)
    expect(result.durationHint).toBe(1400)

    const master = await (await fetchLocal(result.url)).text()
    expect(master).toContain('#EXT-X-STREAM-INF')
    expect(master).not.toContain('https://cdn')

    expect(await service.close()).toBe(true)
    expect(await service.close()).toBe(false)
    await expect(fetchLocal(result.url)).rejects.toThrow()
  })

  it('возвращает отказ, когда потока нет', async () => {
    const service = createStreamService({ episodes: async () => ({ data: { dubs: [] } }), fetch: fakeFetch })
    const result = await service.resolve({ titleId: 1, episodeNumber: 1 })
    expect(result).toEqual({ ok: false, reason: 'stream_unsupported', tried: [] })
  })

  it('сохраняет активный поток до подтверждения ручного перехода', async () => {
    const service = createStreamService({ episodes: async () => ({ data: episodes }), fetch: fakeFetch })
    const args = { titleId: 1, episodeNumber: 1, dub: 'AniLibria' }
    try {
      const active = await service.resolve(args)
      if (!active.ok) throw new Error('Не открылся исходный поток')

      const cancelled = await service.resolve({ ...args, preparationId: 'cancelled' })
      if (!cancelled.ok) throw new Error('Не подготовился поток')
      expect(await service.finishPreparation('cancelled', false)).toBe(true)
      await expect(fetchLocal(cancelled.url)).rejects.toThrow()
      expect((await fetchLocal(active.url)).ok).toBe(true)

      const wrongDub = await service.resolve({ ...args, dub: 'Другая озвучка', preparationId: 'wrong-dub' })
      expect(wrongDub.ok).toBe(false)
      expect((await fetchLocal(active.url)).ok).toBe(true)

      const prepared = await service.resolve({ ...args, preparationId: 'next' })
      if (!prepared.ok) throw new Error('Не подготовился поток')
      expect((await fetchLocal(prepared.url)).ok).toBe(true)
      expect((await fetchLocal(active.url)).ok).toBe(true)
      expect(await service.finishPreparation('next', true)).toBe(true)
      await expect(fetchLocal(active.url)).rejects.toThrow()
      expect((await fetchLocal(prepared.url)).ok).toBe(true)
    } finally {
      await service.dispose()
    }
  })
})

function fetchLocal(url: string): Promise<Response> {
  return fetch(url)
}
