const { app, net } = require('electron')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')

const fixtures = join(__dirname, '../src/core/source/fixtures')
const fixture = (name) => JSON.parse(readFileSync(join(fixtures, `${name}.json`), 'utf8'))
const title = fixture('title').response
const video = fixture('videos').response.find((item) => item.data.player_id === 3)
const feed = fixture('feed')
const media = 'https://media.example.test'
const originalFetch = net.fetch.bind(net)
const perf = process.env.YUMIKO_PERF === '1'
const testDownloads = process.env.YUMIKO_SMOKE_DOWNLOADS === '1'
if (testDownloads) {
  net.isOnline = () => globalThis.yumikoTestOffline !== true
}
const catalog = perf ? Array.from({ length: 500 }, (_, index) => ({
  ...title,
  anime_id: title.anime_id + index,
  title: `Замер тайтла ${String(index + 1).padStart(3, '0')}`,
  poster: Object.fromEntries(Object.keys(title.poster).map((size) => [size, `//static.yani.tv/posters/perf/${index}.jpg`]))
})) : [title]

app.setPath('userData', process.env.YUMIKO_SMOKE_PROFILE)
net.fetch = async (input, init) => {
  const url = new URL(input)
  if (testDownloads && !net.isOnline() && url.hostname !== '127.0.0.1') throw new Error('Fixture offline')
  if (url.hostname === 'api.yani.tv') {
    if (url.pathname === '/feed') return Response.json(feed)
    if (url.pathname === '/anime') {
      const offset = Number(url.searchParams.get('offset') ?? 0)
      const limit = Number(url.searchParams.get('limit') ?? catalog.length)
      return Response.json({ response: catalog.slice(offset, offset + limit) })
    }
    if (url.pathname === '/anime/genres') return Response.json(fixture('genres'))
    if (url.pathname === '/anime/counts/types') return Response.json(fixture('types'))
    if (url.pathname === `/anime/${title.anime_id}`) return Response.json({ response: perf ? catalog[0] : title })
    if (url.pathname.endsWith('/videos')) return Response.json({ response: [{ ...video, duration: 20, skips: {} }] })
  }
  if (perf && url.hostname === 'static.yani.tv' && /^\/posters\/perf\/\d+\.jpg$/.test(url.pathname)) {
    return new Response(readFileSync(join(process.env.YUMIKO_SMOKE_MEDIA, 'poster.jpg')), {
      headers: { 'content-type': 'image/jpeg' }
    })
  }
  if (url.hostname === 'plapi.cdnvideohub.com') {
    if (url.pathname.endsWith('/playlist')) {
      return Response.json({ vt: 'fixture', items: [{ vkId: 'fixture', voiceStudio: 'AniLiberty', episode: 1 }] })
    }
    return Response.json({ status: 'STATUS_OK', sources: { hlsUrl: `${media}/master.m3u8` } })
  }
  if (url.origin === media) {
    if (url.pathname === '/master.m3u8') {
      const resolution = testDownloads ? '1280x720' : '320x180'
      return new Response(`#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=120000,RESOLUTION=${resolution},CODECS="avc1.42c00d,mp4a.40.2"\nindex.m3u8\n`, { headers: { 'content-type': 'application/vnd.apple.mpegurl' } })
    }
    if (/^\/(index\.m3u8|index\d+\.ts)$/.test(url.pathname)) {
      return new Response(readFileSync(join(process.env.YUMIKO_SMOKE_MEDIA, url.pathname.slice(1))), {
        headers: { 'content-type': url.pathname.endsWith('.ts') ? 'video/mp2t' : 'application/vnd.apple.mpegurl' }
      })
    }
  }
  if (url.hostname === '127.0.0.1') return originalFetch(input, init)
  return new Response(null, { status: 404 })
}

require('../out/main/index.js')
