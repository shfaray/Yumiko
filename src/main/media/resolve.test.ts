import { describe, expect, it } from 'vitest'
import { episodeCandidates, resolveInternal } from './resolve'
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
  const base64 = btoa(url)
  return Array.from(base64)
    .map((char) => {
      const code = char.charCodeAt(0)
      const isUpper = code >= 65 && code <= 90
      const isLower = code >= 97 && code <= 122
      if (!isUpper && !isLower) {
        return char
      }
      const min = isUpper ? 65 : 97
      let next = code - 18
      if (next < min) {
        next += 26
      }
      return String.fromCharCode(next)
    })
    .join('')
}

describe('резолверы хостинг-плееров', () => {
  it('Kodik: embed → /ftor → media playlists', async () => {
    const iframe = 'https://kodikplayer.com/season/1/f6d42297e811dc4d18a7c03caf3e9e2a/720p'
    const html = [
      'var type = "seria";',
      'var videoId = "1675474";',
      'var urlParams = \'{"d":"ru.yummyani.me","d_sign":"s","pd":"kodikplayer.com","pd_sign":"s","ref":"https%3A%2F%2Fru.yummyani.me%2F","ref_sign":"s"}\';',
      '<a href="/seria/1675474/741193cf5fc9b7268d19921046d8209b">'
    ].join('\n')
    const media = '#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nseg-1.ts\n'

    const fetch: StreamFetch = async (url) => {
      if (url === iframe) {
        return textResponse(html)
      }
      if (url === 'https://kodikplayer.com/ftor') {
        return textResponse(
          JSON.stringify({
            links: {
              360: [{ src: encodeKodikSrc('https://cdn/360.m3u8') }],
              720: [{ src: encodeKodikSrc('https://cdn/720.m3u8') }]
            }
          }),
          200,
          'application/json'
        )
      }
      if (url.startsWith('https://cdn/')) {
        return textResponse(media, 200, 'application/vnd.apple.mpegurl')
      }
      return textResponse('', 404)
    }

    const stream = await resolveInternal(4, iframe, 'AniLibria', fetch)
    expect(stream.playerId).toBe(4)
    expect(stream.master).toBeNull()
    expect(stream.variants.map((entry) => entry.label)).toEqual(['360p', '720p'])
    expect(stream.variants.every((entry) => entry.declared)).toBe(true)
    expect(stream.expiresAt).toBeNull()
  })

  it('CVH: выбирает озвучку и читает master', async () => {
    const iframe = 'https://ru.yummyani.me/iframeCVH.html?dubbing_code=AnimeVost&anime_id=21747&episode=1'
    const master = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000,RESOLUTION=640x360\n360.m3u8\n'

    const fetch: StreamFetch = async (url) => {
      if (url.includes('sv/playlist')) {
        return textResponse(
          JSON.stringify({
            vt: 'vt',
            items: [
              { vkId: 'other', voiceStudio: 'Студийная Банда', episode: 1 },
              { vkId: 'right', voiceStudio: 'AnimeVost', episode: 1 }
            ]
          }),
          200,
          'application/json'
        )
      }
      if (url.includes('/sv/video/right')) {
        return textResponse(
          JSON.stringify({
            status: 'STATUS_OK',
            sources: { hlsUrl: 'https://vd.okcdn.ru/video.m3u8?expires=1798727589082' }
          }),
          200,
          'application/json'
        )
      }
      if (url.startsWith('https://vd.okcdn.ru/video.m3u8')) {
        return textResponse(master, 200, 'application/vnd.apple.mpegurl')
      }
      return textResponse('', 404)
    }

    const stream = await resolveInternal(3, iframe, 'AnimeVost', fetch)
    expect(stream.master?.url).toContain('okcdn.ru')
    expect(stream.variants).toHaveLength(1)
    expect(stream.variants[0]).toMatchObject({ height: 360, declared: false })
    expect(stream.expiresAt).toBe(1798727589082)
  })

  it('ставит явный плеер первым и пропускает DASH-плееры', () => {
    const episode = {
      number: '1',
      videoId: 1,
      duration: 1400,
      opening: null,
      ending: null,
      iframeUrl: 'https://x'
    }
    const dubs = [
      {
        name: 'AniLibria',
        players: [
          { id: 2, name: 'Плеер Alloha', episodes: [episode] },
          { id: 3, name: 'Плеер CVH', episodes: [episode] },
          { id: 4, name: 'Плеер Kodik', episodes: [episode] }
        ]
      }
    ]
    expect(episodeCandidates(dubs, { episodeNumber: 1 }).map((entry) => entry.playerId)).toEqual([4, 3])
    expect(episodeCandidates(dubs, { episodeNumber: 1, playerId: 3 }).map((entry) => entry.playerId)).toEqual([3, 4])
  })
})
