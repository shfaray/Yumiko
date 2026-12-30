#!/usr/bin/env node
'use strict';
/**
 * What the UI can honestly show about quality.
 *
 * Kodik ships one media playlist per quality key, and the key is not the real
 * resolution (a `720` key can be 854x480). This script resolves the episode,
 * ffprobes every quality and prints declared-vs-real. CVH ships a real master
 * with RESOLUTION, so there the playlist is the source of truth.
 *
 * Usage: node bench/qualities.mjs [--anime 21747] [--episode 1] [--player kodik]
 */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { fetchVideos, resolveKodik, resolveCvh, parseMasterPlaylist, CHROME_UA } = require('../core/resolve.js');

const args = process.argv.slice(2);
const arg = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  if (i >= 0) return args[i + 1];
  const eq = args.find((a) => a.startsWith(`--${name}=`));
  return eq ? eq.slice(name.length + 3) : dflt;
};
const anime = arg('anime', '21747');
const episode = arg('episode', '1');
const player = arg('player', 'kodik');

function probe(url) {
  try {
    const out = execFileSync(
      'ffprobe',
      [
        '-v', 'error',
        '-user_agent', CHROME_UA,
        '-select_streams', 'v:0',
        '-show_entries', 'stream=width,height,codec_name',
        '-of', 'json',
        url,
      ],
      { encoding: 'utf8', timeout: 60000 }
    );
    const stream = JSON.parse(out).streams?.[0];
    return stream ? `${stream.codec_name} ${stream.width}x${stream.height}` : 'no video stream';
  } catch (err) {
    return `ffprobe failed: ${String(err.message).split('\n')[0]}`;
  }
}

const videos = await fetchVideos(anime);
const row = videos.find((v) => v.episode === String(episode) && v.playerId === (player === 'cvh' ? 3 : 4));
if (!row) throw new Error(`no ${player} stream for ${anime} ep ${episode}`);

const resolved = player === 'cvh' ? await resolveCvh(row.iframeUrl) : await resolveKodik(row.iframeUrl);

if (resolved.masterUrl) {
  const text = await (await fetch(resolved.masterUrl, { headers: { 'user-agent': CHROME_UA } })).text();
  resolved.qualities = parseMasterPlaylist(text, resolved.masterUrl);
}

const table = [];
for (const q of resolved.qualities) {
  const real = probe(q.url);
  table.push({ declared: q.label, declaredHeight: q.height, real, urlHost: new URL(q.url).host });
  console.log(`${q.label.padEnd(6)} ${String(q.height).padEnd(5)} ${real.padEnd(28)} ${new URL(q.url).host}`);
}

console.log('\nJSON');
console.log(JSON.stringify({ player, anime, episode, dubbing: row.dubbing, qualities: table }, null, 2));
