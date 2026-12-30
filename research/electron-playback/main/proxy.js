'use strict';
/**
 * Local HTTP proxy on 127.0.0.1.
 *
 * The renderer only ever sees `http://127.0.0.1:<port>/u/<id>/<name>`. The
 * upstream signed URLs, the headers the CDN wants (UA / Origin / Referer) and
 * the 403 handling all live here, in the main process.
 *
 * Playlists are rewritten so every URI (variant, segment, key, map) points
 * back at the proxy. Range is forwarded upstream and passed through, so the
 * media element can still ask for byte ranges if a stream ever needs it.
 */
const http = require('node:http');
const crypto = require('node:crypto');
const { CHROME_UA } = require('../core/resolve.js');

const MAX_CACHE_BYTES = 200 * 1024 * 1024;

class StreamProxy {
  constructor() {
    this.server = null;
    this.port = null;
    this.urls = new Map(); // id -> { url, headers }
    this.texts = new Map(); // id -> playlist body (synthetic master)
    this.raws = new Map(); // id -> { text, contentType }
    this.cache = new Map(); // upstream url -> Buffer
    this.cacheBytes = 0;
    this.stats = { requests: 0, hits: 0, misses: 0, bytesOut: 0, upstreamMs: [], byStatus: {} };
  }

  async start() {
    this.server = http.createServer((req, res) => {
      this.handle(req, res).catch((err) => {
        res.writeHead(502, { 'content-type': 'text/plain' });
        res.end(`proxy error: ${err.message}`);
      });
    });
    await new Promise((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    this.port = this.server.address().port;
    return this.port;
  }

  stop() {
    this.server?.close();
  }

  /** Register an upstream URL + the headers it needs; returns a local URL. */
  publish(url, headers = {}, name = 'master.m3u8') {
    const id = crypto.createHash('sha1').update(url).digest('hex').slice(0, 16);
    this.urls.set(id, { url, headers });
    return `http://127.0.0.1:${this.port}/u/${id}/${name}`;
  }

  /** Serve a generated playlist (e.g. a synthetic master for Kodik). */
  publishText(text) {
    const id = crypto.createHash('sha1').update(text + Date.now()).digest('hex').slice(0, 16);
    this.texts.set(id, text);
    return `http://127.0.0.1:${this.port}/m/${id}/master.m3u8`;
  }

  /** Serve a generated non-HLS resource (used to prove the WebVTT path). */
  publishRaw(text, contentType, name = 'track.vtt') {
    const id = crypto.createHash('sha1').update(text + Date.now()).digest('hex').slice(0, 16);
    this.raws.set(id, { text, contentType });
    return `http://127.0.0.1:${this.port}/x/${id}/${name}`;
  }

  async handle(req, res) {
    const parsed = new URL(req.url, 'http://127.0.0.1');
    const raw = parsed.pathname.match(/^\/x\/([0-9a-f]{16})\//);
    if (raw) {
      const entry = this.raws.get(raw[1]);
      if (!entry) {
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end('unknown resource');
        return;
      }
      const body = Buffer.from(entry.text, 'utf8');
      res.writeHead(200, {
        'content-type': entry.contentType,
        'content-length': String(body.length),
        'access-control-allow-origin': '*',
      });
      res.end(body);
      return;
    }
    const synthetic = parsed.pathname.match(/^\/m\/([0-9a-f]{16})\/master\.m3u8$/);
    if (synthetic) {
      const text = this.texts.get(synthetic[1]);
      if (!text) {
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end('unknown master');
        return;
      }
      const body = Buffer.from(text, 'utf8');
      res.writeHead(200, {
        'content-type': 'application/vnd.apple.mpegurl',
        'content-length': String(body.length),
        'access-control-allow-origin': '*',
        'cache-control': 'no-store',
      });
      res.end(body);
      return;
    }
    const match = parsed.pathname.match(/^\/u\/([0-9a-f]{16})\/(.*)$/);
    if (!match) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
      return;
    }
    const [, id, name] = match;
    const entry = this.urls.get(id);
    if (!entry) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('unknown stream id');
      return;
    }

    this.stats.requests += 1;
    const usp = parsed.searchParams;
    let upstreamUrl = entry.url;
    // Range requests for playlists are not a thing; for byterange playlists we
    // would carry the offset in the query. Not needed by Kodik/CVH.
    if (usp.has('u')) upstreamUrl = usp.get('u');

    const headers = {
      'user-agent': CHROME_UA,
      accept: '*/*',
      ...entry.headers,
    };
    const range = req.headers.range;
    if (range) headers.range = range;

    const started = Date.now();
    let upstream;
    try {
      upstream = await fetch(upstreamUrl, { headers, redirect: 'follow' });
    } catch (err) {
      res.writeHead(502, { 'content-type': 'text/plain' });
      res.end(`upstream failed: ${err.message}`);
      return;
    }
    const upstreamMs = Date.now() - started;
    this.stats.upstreamMs.push(upstreamMs);
    this.stats.byStatus[upstream.status] = (this.stats.byStatus[upstream.status] || 0) + 1;

    const type = upstream.headers.get('content-type') || '';
    // Trust the upstream type/URL, not the local name: the local name exists
    // only so the player and devtools see a sensible file name.
    const isPlaylist = /mpegurl/i.test(type) || /\.m3u8(\?|$)/.test(upstreamUrl);

    if (upstream.status >= 400) {
      // 403/404 from the CDN = the signed URL is dead. Tell the renderer in a
      // way it can act on, instead of a generic media error.
      res.writeHead(upstream.status, {
        'content-type': 'text/plain',
        'access-control-allow-origin': '*',
        'x-yumiko-upstream-status': String(upstream.status),
        'x-yumiko-expired': upstream.status === 403 ? '1' : '0',
      });
      res.end(`upstream ${upstream.status}`);
      return;
    }

    if (isPlaylist) {
      const text = await upstream.text();
      const rewritten = this.rewritePlaylist(text, upstreamUrl, entry.headers);
      const body = Buffer.from(rewritten, 'utf8');
      res.writeHead(200, {
        'content-type': 'application/vnd.apple.mpegurl',
        'content-length': String(body.length),
        'access-control-allow-origin': '*',
        'cache-control': 'no-store',
      });
      res.end(body);
      return;
    }

    // Segment / media: serve from cache when we already have the full bytes.
    const cacheKey = upstreamUrl;
    const ranged = Boolean(range);
    if (!ranged && this.cache.has(cacheKey)) {
      const buf = this.cache.get(cacheKey);
      this.stats.hits += 1;
      res.writeHead(200, {
        'content-type': type || 'application/octet-stream',
        'content-length': String(buf.length),
        'accept-ranges': 'bytes',
        'access-control-allow-origin': '*',
      });
      res.end(buf);
      return;
    }

    const buf = Buffer.from(await upstream.arrayBuffer());
    this.stats.misses += 1;
    const contentRange = upstream.headers.get('content-range');
    // OK.ru CDN answers a Range request with 200 + Content-Range. Browsers
    // (and the media element) expect 206 for a partial response, so normalise.
    const partial = Boolean(range) && (upstream.status === 206 || Boolean(contentRange));
    if (!ranged && !partial && !/connector|cable|wasm/i.test(type)) {
      this.remember(cacheKey, buf);
    }
    this.stats.bytesOut += buf.length;
    const status = partial ? 206 : 200;
    const headersOut = {
      'content-type': type || 'application/octet-stream',
      'content-length': String(buf.length),
      'accept-ranges': 'bytes',
      'access-control-allow-origin': '*',
      'access-control-expose-headers': 'content-range, content-length, accept-ranges',
    };
    if (contentRange) headersOut['content-range'] = contentRange;
    res.writeHead(status, headersOut);
    res.end(req.method === 'HEAD' ? undefined : buf);
  }

  remember(url, buf) {
    if (this.cacheBytes + buf.length > MAX_CACHE_BYTES) {
      const oldest = this.cache.keys().next().value;
      if (oldest) {
        this.cacheBytes -= this.cache.get(oldest).length;
        this.cache.delete(oldest);
      }
    }
    this.cache.set(url, buf);
    this.cacheBytes += buf.length;
  }

  /** Point every playlist URI back at the proxy. */
  rewritePlaylist(text, baseUrl, headers) {
    const rewriteUri = (uri) => {
      const abs = new URL(uri, baseUrl).toString();
      const name = new URL(abs).pathname.split('/').pop() || 'seg';
      return this.publish(abs, headers, name.endsWith('.m3u8') || name.includes('manifest') ? name : name);
    };
    return text
      .split(/\r?\n/)
      .map((line) => {
        if (!line) return line;
        if (line.startsWith('#')) {
          // Rewrite URI="..." inside EXT-X-KEY / EXT-X-MAP / EXT-X-MEDIA.
          return line.replace(/URI="([^"]+)"/g, (_, uri) => `URI="${rewriteUri(uri)}"`);
        }
        return rewriteUri(line.trim());
      })
      .join('\n');
  }

  snapshot() {
    const times = this.stats.upstreamMs.slice().sort((a, b) => a - b);
    return {
      port: this.port,
      requests: this.stats.requests,
      cacheHits: this.stats.hits,
      cacheMisses: this.stats.misses,
      cacheBytes: this.cacheBytes,
      bytesOut: this.stats.bytesOut,
      byStatus: this.stats.byStatus,
      upstreamMedianMs: times.length ? times[Math.floor(times.length / 2)] : null,
      upstreamP95Ms: times.length ? times[Math.floor(times.length * 0.95)] : null,
    };
  }
}

module.exports = { StreamProxy };
