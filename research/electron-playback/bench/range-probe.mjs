#!/usr/bin/env node
'use strict';
/**
 * Does Range matter for HLS, and does our proxy honor it?
 *
 * HLS seeking is segment-addressed: hls.js keeps the segment index from the
 * media playlist and loads the segment that covers the target time. Byte ranges
 * only matter for EXT-X-BYTERANGE playlists or a progressive file. This probe
 * measures what the CDNs actually do, then checks the proxy pass-through.
 *
 * Usage: node bench/range-probe.mjs [--anime 21747] [--episode 1]
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { fetchVideos, resolveKodik, resolveCvh, CHROME_UA } = require('../core/resolve.js');
const { StreamProxy } = require('../main/proxy.js');

const args = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  if (i >= 0) return args[i + 1];
  const eq = args.find((a) => a.startsWith(`--${name}=`));
  return eq ? eq.slice(name.length + 3) : dflt;
};
const anime = arg('anime', '21747');
const episode = arg('episode', '1');

function firstUri(text, base) {
  const uri = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith('#'));
  return uri ? new URL(uri, base).toString() : null;
}

async function head(url, range) {
  const headers = { 'user-agent': CHROME_UA };
  if (range) headers.range = range;
  const res = await fetch(url, { headers });
  const body = Buffer.from(await res.arrayBuffer());
  return {
    status: res.status,
    acceptRanges: res.headers.get('accept-ranges'),
    contentRange: res.headers.get('content-range'),
    contentLength: Number(res.headers.get('content-length') || 0),
    gotBytes: body.length,
  };
}

const videos = await fetchVideos(anime);
const out = {};

const kodikRow = videos.find((v) => v.episode === String(episode) && v.playerId === 4);
if (kodikRow) {
  const stream = await resolveKodik(kodikRow.iframeUrl);
  const q = stream.qualities.at(-1);
  const playlist = await (await fetch(q.url, { headers: { 'user-agent': CHROME_UA } })).text();
  const segment = firstUri(playlist, q.url);
  out.kodik = {
    playlist: await head(q.url),
    playlistRange: await head(q.url, 'bytes=0-99'),
    segmentUrl: segment,
    segment: await head(segment),
    segmentRange: await head(segment, 'bytes=0-1023'),
    hasByterange: playlist.includes('EXT-X-BYTERANGE'),
  };
}

const cvhRow = videos.find((v) => v.episode === String(episode) && v.playerId === 3);
if (cvhRow) {
  const stream = await resolveCvh(cvhRow.iframeUrl);
  const master = await (await fetch(stream.masterUrl, { headers: { 'user-agent': CHROME_UA } })).text();
  const variantUrl = firstUri(master, stream.masterUrl);
  const variant = await (await fetch(variantUrl, { headers: { 'user-agent': CHROME_UA } })).text();
  const segment = firstUri(variant, variantUrl);
  out.cvh = {
    masterRange: await head(stream.masterUrl, 'bytes=0-99'),
    segmentUrl: segment,
    segment: await head(segment),
    segmentRange: await head(segment, 'bytes=0-1023'),
    segmentRangeMid: await head(segment, 'bytes=500000-500999'),
    hasByterange: variant.includes('EXT-X-BYTERANGE'),
  };

  // Proxy pass-through on the same segment.
  const proxy = new StreamProxy();
  await proxy.start();
  const local = proxy.publish(segment, {}, 'seg.ts');
  out.proxy = {
    localUrl: local,
    noRange: await head(local),
    range: await head(local, 'bytes=0-1023'),
    rangeMid: await head(local, 'bytes=500000-500999'),
    hitSecondTime: await (async () => {
      await head(local);
      return head(local);
    })(),
  };
  proxy.stop();
}

console.log(JSON.stringify(out, null, 2));
