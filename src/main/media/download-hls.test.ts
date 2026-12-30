import { describe, expect, it } from 'vitest'
import { loadDownloadPlaylist } from './download-hls'

const variant = {
  id: '720', label: '720p', height: 720, bandwidth: null, declared: true,
  url: 'https://example.test/stream/index.m3u8', headers: {}
}

describe('плейлист загрузки', () => {
  it('сохраняет init и порядок сегментов при обновлении подписей', async () => {
    const playlist = (signature: string) => async () => new Response(
      `#EXTM3U\n#EXT-X-MAP:URI="init.mp4?sig=${signature}"\n#EXTINF:2,\n001.m4s?sig=${signature}\n#EXT-X-ENDLIST\n`
    )
    const previous = await loadDownloadPlaylist(playlist('old'), variant)
    const refreshed = await loadDownloadPlaylist(playlist('new'), variant)
    expect(refreshed.urls).toEqual([
      'https://example.test/stream/init.mp4?sig=new', 'https://example.test/stream/001.m4s?sig=new'
    ])
    expect(refreshed.fingerprint).toBe(previous.fingerprint)
  })

  it('отклоняет шифрованный плейлист до загрузки сегментов', async () => {
    const playlist = async () => new Response(
      '#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="key"\n#EXTINF:2,\n001.ts\n#EXT-X-ENDLIST\n'
    )
    await expect(loadDownloadPlaylist(playlist, variant)).rejects.toMatchObject({ code: 'stream_unsupported' })
  })
})
