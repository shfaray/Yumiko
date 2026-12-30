import { describe, expect, it } from 'vitest'
import {
  cvhExpiryFromUrl,
  cvhPlaylistUrl,
  cvhVideoUrl,
  parseCvhEmbed,
  parseCvhPlaylist,
  parseCvhVideo,
  selectCvhItem
} from './cvh'

describe('CVH', () => {
  it('разбирает embed-ссылку', () => {
    const embed = parseCvhEmbed(
      'https://ru.yummyani.me/iframeCVH.html?dubbing_code=AnimeVost&anime_id=21747&episode=1'
    )
    expect(embed).toEqual({ animeId: '21747', episode: '1', dubbingCode: 'AnimeVost' })
    expect(cvhPlaylistUrl(embed)).toContain('id=21747')
    expect(cvhPlaylistUrl(embed)).toContain('ep=1')
    expect(cvhVideoUrl('vk 1', 'vt/x')).toContain('video/vk%201?vt=vt%2Fx')
  })

  it('выбирает дорожку по озвучке, а не первый элемент', () => {
    const playlist = parseCvhPlaylist({
      vt: 'vt',
      items: [
        { vkId: '1', voiceStudio: 'Студийная Банда', voiceType: 'Многоголосый', episode: 1 },
        { vkId: '2', voiceStudio: 'AnimeVost', voiceType: 'Многоголосый', episode: 1 }
      ]
    })
    const embed = parseCvhEmbed('https://ru.yummyani.me/iframeCVH.html?dubbing_code=AnimeVost&anime_id=1&episode=1')
    expect(selectCvhItem(playlist.items, embed).vkId).toBe('2')
  })

  it('отдаёт HLS-ссылку и срок', () => {
    const video = parseCvhVideo({
      status: 'STATUS_OK',
      sources: { hlsUrl: 'https://vd686.okcdn.ru/video.m3u8?cmd=videoPlayerCdn&expires=1798727589082&srcIp=1.2.3.4' }
    })
    expect(video.hlsUrl).toContain('okcdn.ru')
    expect(video.expiresAt).toBe(1798727589082)
    expect(cvhExpiryFromUrl('https://x/video.m3u8')).toBeNull()
  })

  it('не считает поток доступным при чужом статусе', () => {
    expect(() => parseCvhVideo({ status: 'STATUS_FAIL' })).toThrow('CVH')
  })
})
