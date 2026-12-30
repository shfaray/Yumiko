import { describe, expect, it, vi } from 'vitest'
import { createStreamProxy } from './proxy'
import type { StreamFetch } from './http'

interface FakeResponse {
  status: number
  contentType: string
  body: string
  contentRange?: string
}

function fakeFetch(routes: Record<string, FakeResponse>): StreamFetch {
  return async (url) => {
    const route = routes[url]
    if (!route) {
      return {
        status: 404,
        headers: { get: () => null },
        text: async () => '',
        arrayBuffer: async () => new ArrayBuffer(0)
      }
    }
    const bytes = Buffer.from(route.body)
    return {
      status: route.status,
      headers: {
        get: (name: string) => {
          if (name.toLowerCase() === 'content-type') {
            return route.contentType
          }
          if (name.toLowerCase() === 'content-range') {
            return route.contentRange ?? null
          }
          return null
        }
      },
      text: async () => route.body,
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    }
  }
}

const MASTER = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000,RESOLUTION=640x360\nvariant/360.m3u8\n'
const MEDIA = '#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nseg-1.ts\n'

describe('локальный прокси потока', () => {
  it('переписывает плейлисты на свой origin и проксирует сегменты', async () => {
    const fetch = vi.fn(
      fakeFetch({
        'https://cdn.example/master.m3u8': { status: 200, contentType: 'application/vnd.apple.mpegurl', body: MASTER },
        'https://cdn.example/variant/360.m3u8': { status: 200, contentType: 'application/vnd.apple.mpegurl', body: MEDIA },
        'https://cdn.example/variant/seg-1.ts': { status: 200, contentType: 'video/mp2t', body: 'SEGMENT' }
      })
    )
    const proxy = createStreamProxy({ fetch })
    await proxy.start()

    const masterUrl = proxy.publish('https://cdn.example/master.m3u8', {}, 'master.m3u8')
    const master = await (await fetchLocal(masterUrl)).text()
    expect(master).toContain('http://127.0.0.1:')
    expect(master).not.toContain('https://cdn.example')

    const variantUrl = master.split('\n').find((line) => line.startsWith('http://'))
    expect(variantUrl).toBeDefined()
    const variant = await (await fetchLocal(variantUrl as string)).text()
    const segmentUrl = variant.split('\n').find((line) => line.startsWith('http://'))
    expect(segmentUrl).toBeDefined()

    const first = await fetchLocal(segmentUrl as string)
    expect(await first.text()).toBe('SEGMENT')
    const second = await fetchLocal(segmentUrl as string)
    expect(await second.text()).toBe('SEGMENT')
    // master + variant + один сегмент: второй сегмент из кеша.
    expect(fetch.mock.calls.filter(([url]) => url === 'https://cdn.example/variant/seg-1.ts')).toHaveLength(1)

    await proxy.stop()
  })

  it('нормализует Range в 206 и отдаёт 404 на произвольный URL', async () => {
    const fetch = fakeFetch({
      'https://cdn.example/seg.ts': {
        status: 200,
        contentType: 'video/mp2t',
        body: '0123456789',
        contentRange: 'bytes 0-9/10'
      }
    })
    const proxy = createStreamProxy({ fetch })
    await proxy.start()
    const local = proxy.publish('https://cdn.example/seg.ts', {}, 'seg.ts')

    const ranged = await fetchLocal(local, { headers: { Range: 'bytes=0-4' } })
    expect(ranged.status).toBe(206)
    expect(ranged.headers.get('x-yumiko-expired')).toBeNull()

    const arbitrary = await fetchLocal(`http://127.0.0.1:${new URL(local).port}/anything`)
    expect(arbitrary.status).toBe(404)

    const wrongToken = await fetchLocal(local.replace('/s/', '/s/wrong/'))
    expect(wrongToken.status).toBe(404)

    await proxy.stop()
    await expect(fetchLocal(local)).rejects.toThrow()
  })

  it('помечает протухшую ссылку заголовком', async () => {
    const proxy = createStreamProxy({
      fetch: fakeFetch({ 'https://cdn.example/dead.m3u8': { status: 403, contentType: 'text/plain', body: '' } })
    })
    await proxy.start()
    const local = proxy.publish('https://cdn.example/dead.m3u8', {}, 'dead.m3u8')
    const response = await fetchLocal(local)
    expect(response.status).toBe(403)
    expect(response.headers.get('x-yumiko-expired')).toBe('1')
    await proxy.stop()
  })
})

function fetchLocal(url: string, init?: RequestInit): Promise<Response> {
  return fetch(url, init)
}
