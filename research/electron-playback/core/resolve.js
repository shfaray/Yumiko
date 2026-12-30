'use strict';
/**
 * Resolvers for the two "no browser required" hosting players: Kodik and CVH.
 * Main process only: every network call to the source goes through here.
 *
 * This is a research prototype, not application code. It is deliberately
 * self-contained so that the resolved stream can be handed to the renderer
 * through the small contract described in docs/research/electron-playback.md.
 */

const CHROME_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) ' +
  'Chrome/131.0.0.0 Safari/537.36';

const BROWSER_HEADERS = {
  'user-agent': CHROME_UA,
  accept: '*/*',
  'accept-language': 'ru-RU,ru;q=0.9,en;q=0.8',
};

async function getText(url, headers = {}) {
  const res = await fetch(url, { headers: { ...BROWSER_HEADERS, ...headers } });
  const body = await res.text();
  return { status: res.status, headers: res.headers, body };
}

async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers: { ...BROWSER_HEADERS, ...headers } });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch (_) {
    /* leave null */
  }
  return { status: res.status, headers: res.headers, json, text };
}

/** YummyAnime `/anime/{id}/videos` -> flat list of embed entries. */
async function fetchVideos(animeId) {
  const { json } = await getJson(`https://api.yani.tv/anime/${animeId}/videos`);
  const rows = json?.response ?? [];
  return rows.map((row) => ({
    playerId: row?.data?.player_id,
    player: row?.data?.player,
    dubbing: row?.data?.dubbing,
    episode: String(row?.number ?? ''),
    iframeUrl: row?.iframe_url,
    duration: row?.duration ?? null,
    videoId: row?.video_id ?? null,
  }));
}

// ---------------------------------------------------------------------------
// Kodik
// ---------------------------------------------------------------------------

/** Kodik obfuscation: shift every letter by +18 (A-Z / a-z, wrapping), then base64. */
function kodikDecodeSrc(src) {
  if (src.includes('//')) return src;
  const shifted = Array.from(src)
    .map((ch) => {
      const code = ch.charCodeAt(0);
      const isUpper = code >= 65 && code <= 90;
      const isLower = code >= 97 && code <= 122;
      if (!isUpper && !isLower) return ch;
      const max = isUpper ? 90 : 122;
      let next = code + 18;
      if (next > max) next -= 26;
      return String.fromCharCode(next);
    })
    .join('');
  const padded = shifted + '='.repeat((4 - (shifted.length % 4)) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

function pickKodikHash(html, embedUrl) {
  const fromHtml = html.match(/\/seria\/(\d+)\/([0-9a-f]{32})/);
  if (fromHtml) return fromHtml[2];
  const fromUrl = embedUrl.match(/\/(?:season|seria|video)\/\d+\/([0-9a-f]{32})/);
  return fromUrl ? fromUrl[1] : null;
}

async function resolveKodik(embedUrl) {
  const started = Date.now();
  const page = await getText(embedUrl, { referer: 'https://ru.yummyani.me/' });
  if (page.status !== 200) throw new Error(`kodik embed ${page.status}`);

  const type = page.body.match(/var type = "(.*?)"/)?.[1];
  const videoId = page.body.match(/var videoId = "(.*?)"/)?.[1];
  const rawParams = page.body.match(/var urlParams = '(.*?)';/)?.[1];
  if (!type || !videoId || !rawParams) throw new Error('kodik embed: markers not found');

  const params = JSON.parse(rawParams);
  const hash = pickKodikHash(page.body, embedUrl);
  if (!hash) throw new Error('kodik: seria hash not found');

  const form = new URLSearchParams({
    d: params.d,
    d_sign: params.d_sign,
    pd: params.pd,
    pd_sign: params.pd_sign,
    ref: decodeURIComponent(params.ref || ''),
    ref_sign: params.ref_sign,
    type,
    id: videoId,
    hash,
  });

  const ftor = await fetch('https://kodikplayer.com/ftor', {
    method: 'POST',
    headers: {
      ...BROWSER_HEADERS,
      'content-type': 'application/x-www-form-urlencoded',
    },
    body: form.toString(),
  });
  if (ftor.status !== 200) throw new Error(`kodik /ftor ${ftor.status}`);
  const payload = await ftor.json();
  const links = payload?.links ?? {};
  const qualities = Object.keys(links)
    .map((q) => ({
      label: `${q}p`,
      height: Number(q),
      url: kodikDecodeSrc(links[q][0].src),
      declaredHeight: Number(q),
    }))
    .sort((a, b) => a.height - b.height);

  if (!qualities.length) throw new Error('kodik: empty links');

  return {
    playerId: 4,
    player: 'kodik',
    type,
    videoId,
    // Kodik has one media playlist per quality: quality == picking a playlist.
    masterUrl: null,
    qualities,
    // The signed path carries "<expiry>:<checksum>"; Kodik does not document it.
    expiresAt: kodikExpiryFromUrl(qualities[0].url),
    resolveMs: Date.now() - started,
    resolverNotes: { requestedAt: new Date().toISOString() },
  };
}

/**
 * Kodik signs the path segment as `.../{42 hex}:2026123019`.
 * The suffix is `YYYYMMDDHH` (date + hour) in all observed samples, so we can
 * derive a conservative expiry without any extra request.
 */
function kodikExpiryFromUrl(url) {
  const m = url.match(/:(\d{10})\//);
  if (!m) return null;
  const raw = m[1];
  const year = raw.slice(0, 4);
  const month = raw.slice(4, 6);
  const day = raw.slice(6, 8);
  const hour = raw.slice(8, 10);
  const iso = `${year}-${month}-${day}T${hour}:00:00+03:00`;
  const ts = Date.parse(iso);
  return Number.isFinite(ts) ? ts : null;
}

// ---------------------------------------------------------------------------
// CVH (cdnvideohub -> OK.ru / VK CDN)
// ---------------------------------------------------------------------------

function parseCvhEmbed(iframeUrl) {
  const u = new URL(iframeUrl);
  return {
    animeId: u.searchParams.get('anime_id'),
    episode: u.searchParams.get('episode') ?? '1',
    dubbingCode: u.searchParams.get('dubbing_code'),
  };
}

async function resolveCvh(iframeUrl) {
  const started = Date.now();
  const { animeId, episode, dubbingCode } = parseCvhEmbed(iframeUrl);

  const playlistUrl =
    'https://plapi.cdnvideohub.com/api/v1/player/sv/playlist' +
    `?pub=745&aggr=mali&id=${encodeURIComponent(animeId)}&inct=true&ep=${encodeURIComponent(episode)}`;
  const playlist = await getJson(playlistUrl);
  if (playlist.status !== 200) throw new Error(`cvh playlist ${playlist.status}`);
  const items = playlist.json?.items ?? [];
  const vt = playlist.json?.vt;

  const wanted = items.filter((item) => item.voiceStudio === dubbingCode);
  const item = wanted.find((i) => String(i.episode ?? '') === String(episode)) ?? wanted[0];
  if (!item) throw new Error(`cvh: voice ${dubbingCode} not found in playlist`);

  const video = await getJson(
    `https://plapi.cdnvideohub.com/api/v1/player/sv/video/${encodeURIComponent(item.vkId)}?vt=${encodeURIComponent(vt)}`,
    { origin: 'https://ru.yummyani.me' }
  );
  if (video.status !== 200) throw new Error(`cvh video ${video.status}`);
  if (video.json?.status !== 'STATUS_OK') throw new Error(`cvh status ${video.json?.status}`);

  const masterUrl = video.json?.sources?.hlsUrl;
  if (!masterUrl) throw new Error('cvh: no hlsUrl');

  const expiresAt = Number(new URL(masterUrl).searchParams.get('expires')?.slice(0, 13)) || null;

  return {
    playerId: 3,
    player: 'cvh',
    type: playlist.json?.isSerial ? 'serial' : 'movie',
    masterUrl,
    qualities: [], // filled from the master playlist by main/stream-service.js
    expiresAt,
    resolveMs: Date.now() - started,
    resolverNotes: {
      voiceStudio: item.voiceStudio,
      voiceType: item.voiceType,
      vkId: item.vkId,
      requestedAt: new Date().toISOString(),
    },
  };
}

// ---------------------------------------------------------------------------
// Master playlist parsing (CVH gives a real master; Kodik does not)
// ---------------------------------------------------------------------------

function parseMasterPlaylist(text, baseUrl) {
  const lines = text.split(/\r?\n/);
  const out = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line.startsWith('#EXT-X-STREAM-INF')) continue;
    const attrs = {};
    for (const part of line.slice(line.indexOf(':') + 1).split(/,(?=[A-Z-]+=)/)) {
      const idx = part.indexOf('=');
      if (idx < 0) continue;
      attrs[part.slice(0, idx).trim()] = part.slice(idx + 1).trim().replace(/^"|"$/g, '');
    }
    let j = i + 1;
    while (j < lines.length && (lines[j].trim() === '' || lines[j].startsWith('#'))) j += 1;
    const uri = lines[j]?.trim();
    if (!uri) continue;
    const [w, h] = (attrs.RESOLUTION || '0x0').split('x').map(Number);
    out.push({
      label: h ? `${h}p` : attrs.QUALITY || 'auto',
      height: h || 0,
      width: w || 0,
      bandwidth: Number(attrs.BANDWIDTH || 0),
      url: new URL(uri, baseUrl).toString(),
      qualityTag: attrs.QUALITY || null,
    });
  }
  return out.sort((a, b) => a.height - b.height);
}

module.exports = {
  CHROME_UA,
  BROWSER_HEADERS,
  fetchVideos,
  resolveKodik,
  resolveCvh,
  parseMasterPlaylist,
  kodikDecodeSrc,
};
