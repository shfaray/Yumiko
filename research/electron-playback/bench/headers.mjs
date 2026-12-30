#!/usr/bin/env node
'use strict';
/**
 * Header / CORS probe for the two no-browser HLS hosting players.
 *
 * Answers, with real requests:
 *   - which request headers the CDN requires (UA / Origin / Referer);
 *   - whether the CDN sends Access-Control-Allow-Origin at all, i.e. whether a
 *     renderer fetch (hls.js) can read the playlist/segment cross-origin;
 *   - whether Range is supported on playlists and segments.
 *
 * Usage: node bench/headers.mjs [--anime 21747] [--episode 1] [--kodik-embed URL]
 * Writes bench/headers.json next to this file.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const { fetchVideos, resolveKodik, resolveCvh, CHROME_UA } = require('../core/resolve.js');

const ORIGIN_RENDERER = 'app://yumiko';

function pickEpisode(videos, playerId, episode) {
  return videos.find((v) => v.playerId === playerId && v.episode === String(episode));
}

async function probe(url, { headers = {}, method = 'GET', range = null } = {}) {
  const h = { 'user-agent': CHROME_UA, ...headers };
  if (range) h.range = range;
  const started = Date.now();
  let res;
  try {
    res = await fetch(url, { method, headers: h, redirect: 'follow' });
  } catch (err) {
    return { url, error: String(err), ms: Date.now() - started };
  }
  const body = method === 'HEAD' ? '' : await res.text();
  const pick = (name) => res.headers.get(name);
  return {
    url,
    status: res.status,
    ms: Date.now() - started,
    bytes: Buffer.byteLength(body),
    acao: pick('access-control-allow-origin'),
    acac: pick('access-control-allow-credentials'),
    acam: pick('access-control-allow-methods'),
    acah: pick('access-control-allow-headers'),
    expose: pick('access-control-expose-headers'),
    acceptRanges: pick('accept-ranges'),
    contentRange: pick('content-range'),
    contentType: pick('content-type'),
    cacheControl: pick('cache-control'),
    expires: pick('expires'),
    server: pick('server'),
    body,
  };
}

function firstUri(playlistText, baseUrl) {
  const lines = playlistText.split(/\r?\n/).map((l) => l.trim());
  const uri = lines.find((l) => l && !l.startsWith('#'));
  return uri ? new URL(uri, baseUrl).toString() : null;
}

async function main() {
  const args = process.argv.slice(2);
  const arg = (name, dflt) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : dflt;
  };
  const animeId = arg('anime', '21747');
  const episode = arg('episode', '1');

  const videos = await fetchVideos(animeId);
  const kodikRow = pickEpisode(videos, 4, episode);
  const cvhRow = pickEpisode(videos, 3, episode);
  console.log(`anime ${animeId} ep ${episode}: kodik=${!!kodikRow} cvh=${!!cvhRow}`);

  const out = { generatedAt: new Date().toISOString(), animeId, episode, streams: {} };

  // ---------------- Kodik ----------------
  if (kodikRow) {
    const stream = await resolveKodik(kodikRow.iframeUrl);
    const q = stream.qualities.at(-1);
    const base = { ...probeDefaults() };
    const plain = await probe(q.url);
    const withOrigin = await probe(q.url, { headers: { origin: ORIGIN_RENDERER } });
    const withReferer = await probe(q.url, { headers: { referer: 'https://ru.yummyani.me/' } });
    const withRange = await probe(q.url, { headers: { origin: ORIGIN_RENDERER }, range: 'bytes=0-1023' });
    const segmentUrl = firstUri(plain.body, q.url);
    const segPlain = segmentUrl ? await probe(segmentUrl) : null;
    const segCors = segmentUrl ? await probe(segmentUrl, { headers: { origin: ORIGIN_RENDERER } }) : null;
    const segRange = segmentUrl
      ? await probe(segmentUrl, { headers: { origin: ORIGIN_RENDERER }, range: 'bytes=0-1023' })
      : null;
    out.streams.kodik = strip({
      resolved: { qualityKey: q.label, url: q.url, expiresAt: stream.expiresAt },
      playlist: { plain, withOrigin, withReferer, withRange },
      segment: { url: segmentUrl, plain: segPlain, cors: segCors, range: segRange },
      base,
    });
  }

  // ---------------- CVH ----------------
  if (cvhRow) {
    const stream = await resolveCvh(cvhRow.iframeUrl);
    const master = await probe(stream.masterUrl);
    const masterOrigin = await probe(stream.masterUrl, { headers: { origin: ORIGIN_RENDERER } });
    const noBrowserUa = await probe(stream.masterUrl, {
      headers: { 'user-agent': 'curl/8.5.0' },
    });
    const variantUrl = firstUri(master.body, stream.masterUrl);
    const variant = variantUrl ? await probe(variantUrl) : null;
    const variantOrigin = variantUrl ? await probe(variantUrl, { headers: { origin: ORIGIN_RENDERER } }) : null;
    const segmentUrl = variant?.body ? firstUri(variant.body, variantUrl) : null;
    const segment = segmentUrl ? await probe(segmentUrl) : null;
    const segmentRange = segmentUrl ? await probe(segmentUrl, { headers: { origin: ORIGIN_RENDERER }, range: 'bytes=0-1023' }) : null;
    out.streams.cvh = strip({
      masterUrl: stream.masterUrl,
      expiresAt: stream.expiresAt,
      master: { plain: master, withOrigin: masterOrigin, curlUa: noBrowserUa },
      variant: { url: variantUrl, plain: variant, withOrigin: variantOrigin },
      segment: { url: segmentUrl, plain: segment, range: segmentRange },
    });
  }

  const file = path.join(HERE, 'headers.json');
  fs.writeFileSync(file, JSON.stringify(out, null, 2));
  console.log(`wrote ${file}`);
}

function probeDefaults() {
  return {};
}

/** Drop the (large) playlist bodies from the saved JSON, keep URIs only. */
function strip(obj) {
  const copy = JSON.parse(JSON.stringify(obj));
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (node && typeof node === 'object') {
      if (typeof node.body === 'string') node.bodyPreview = node.body.split(/\r?\n/).slice(0, 12).join('\n');
      delete node.body;
      Object.values(node).forEach(walk);
    }
  };
  walk(copy);
  return copy;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
