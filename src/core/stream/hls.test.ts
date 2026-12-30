import { describe, expect, it } from 'vitest'
import {
  isMasterPlaylist,
  isPlaylistUrl,
  parseAttributeList,
  parseMasterPlaylist,
  parseMediaPlaylist,
  rewritePlaylist
} from './hls'

describe('HLS-плейлисты', () => {
  it('разбирает атрибуты с запятыми внутри кавычек', () => {
    const attributes = parseAttributeList('BANDWIDTH=3350120,CODECS="avc1.4d401f,mp4a.40.2",RESOLUTION=1280x720')
    expect(attributes).toEqual({
      BANDWIDTH: '3350120',
      CODECS: 'avc1.4d401f,mp4a.40.2',
      RESOLUTION: '1280x720'
    })
  })

  it('строит варианты master-плейлиста с абсолютными URL', () => {
    const text = [
      '#EXTM3U',
      '#EXT-X-STREAM-INF:BANDWIDTH=1000,RESOLUTION=640x360',
      '360/index.m3u8',
      '#EXT-X-STREAM-INF:BANDWIDTH=3000,RESOLUTION=1280x720',
      'https://cdn.example/720/index.m3u8',
      '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="Русские",LANGUAGE="ru",URI="subs/ru.vtt"'
    ].join('\n')

    expect(isMasterPlaylist(text)).toBe(true)
    const master = parseMasterPlaylist(text, 'https://cdn.example/master.m3u8')
    expect(master.variants).toHaveLength(2)
    expect(master.variants[0]).toMatchObject({ height: 360, bandwidth: 1000, uri: 'https://cdn.example/360/index.m3u8' })
    expect(master.variants[1]?.uri).toBe('https://cdn.example/720/index.m3u8')
    expect(master.renditions[0]).toMatchObject({ type: 'SUBTITLES', name: 'Русские', uri: 'https://cdn.example/subs/ru.vtt' })
  })

  it('переписывает сегменты, EXT-X-MAP, EXT-X-KEY и EXT-X-MEDIA', () => {
    const text = [
      '#EXTM3U',
      '#EXT-X-KEY:METHOD=AES-128,URI="key.bin"',
      '#EXT-X-MAP:URI="init.mp4"',
      '#EXTINF:4,',
      'seg-1.m4s',
      '#EXTINF:4,',
      'https://other.example/seg-2.m4s'
    ].join('\n')

    const seen: string[] = []
    const rewritten = rewritePlaylist(text, 'https://cdn.example/path/media.m3u8', (url) => {
      seen.push(url)
      return `http://127.0.0.1:9/r/${seen.length}`
    })

    expect(seen).toEqual([
      'https://cdn.example/path/key.bin',
      'https://cdn.example/path/init.mp4',
      'https://cdn.example/path/seg-1.m4s',
      'https://other.example/seg-2.m4s'
    ])
    expect(rewritten).toContain('URI="http://127.0.0.1:9/r/1"')
    expect(rewritten).toContain('http://127.0.0.1:9/r/3')
  })

  it('разбирает media-плейлист и определяет расширение', () => {
    const text = ['#EXTM3U', '#EXT-X-TARGETDURATION:6', '#EXTINF:6,', 'seg.ts'].join('\n')
    const media = parseMediaPlaylist(text, 'https://cdn.example/a/b.m3u8')
    expect(media.targetDuration).toBe(6)
    expect(media.segments).toEqual(['https://cdn.example/a/seg.ts'])
    expect(isPlaylistUrl('https://cdn.example/a/b.m3u8?token=1')).toBe(true)
    expect(isPlaylistUrl('https://cdn.example/a/seg.ts')).toBe(false)
  })
})
