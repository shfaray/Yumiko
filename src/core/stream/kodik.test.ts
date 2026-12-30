import { describe, expect, it } from 'vitest'
import { buildKodikForm, decodeKodikSrc, kodikExpiryFromUrl, parseKodikEmbed, parseKodikLinks } from './kodik'

/** Обратная операция к обфускации Kodik: base64, затем сдвиг букв на −18. */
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

describe('Kodik', () => {
  it('декодирует src и не трогает готовый URL', () => {
    const url = 'https://p14.solodcdn.com/s/m/abc:2026123019/720.mp4:hls:manifest.m3u8'
    expect(decodeKodikSrc(encodeKodikSrc(url))).toBe(url)
    expect(decodeKodikSrc(url)).toBe(url)
  })

  it('разбирает embed и собирает форму /ftor', () => {
    const html = [
      'var type = "seria";',
      'var videoId = "1675474";',
      'var urlParams = \'{"d":"ru.yummyani.me","d_sign":"s1","pd":"kodikplayer.com","pd_sign":"s2","ref":"https%3A%2F%2Fru.yummyani.me%2F","ref_sign":"s3"}\';',
      '<a href="/seria/1675474/741193cf5fc9b7268d19921046d8209b">'
    ].join('\n')

    const embed = parseKodikEmbed(html, 'https://kodikplayer.com/season/123403/f6d42297e811dc4d18a7c03caf3e9e2a/720p')
    expect(embed.type).toBe('seria')
    expect(embed.videoId).toBe('1675474')
    expect(embed.hash).toBe('741193cf5fc9b7268d19921046d8209b')
    expect(buildKodikForm(embed)).toMatchObject({
      d: 'ru.yummyani.me',
      ref: 'https://ru.yummyani.me/',
      type: 'seria',
      id: '1675474'
    })
  })

  it('падает, когда embed изменился', () => {
    expect(() => parseKodikEmbed('<html></html>', 'https://kodikplayer.com/video/1/abc')).toThrow('Kodik')
  })

  it('сортирует качества и декодирует ссылки', () => {
    const links = parseKodikLinks({
      default: 360,
      links: {
        720: [{ src: encodeKodikSrc('https://cdn/720.m3u8'), type: 'application/x-mpegURL' }],
        360: [{ src: encodeKodikSrc('https://cdn/360.m3u8'), type: 'application/x-mpegURL' }]
      }
    })
    expect(links.map((entry) => entry.declaredHeight)).toEqual([360, 720])
    expect(links[1]?.url).toBe('https://cdn/720.m3u8')
  })

  it('выводит срок из подписи', () => {
    expect(kodikExpiryFromUrl('https://cdn/x:2026123019/720.m3u8')).toBe(Date.parse('2026-12-30T19:00:00+03:00'))
    expect(kodikExpiryFromUrl('https://cdn/no-signature')).toBeNull()
  })
})
