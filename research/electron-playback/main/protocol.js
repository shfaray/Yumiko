'use strict';
/**
 * Custom protocol transport: `yumi-stream://<id>/<name>`.
 *
 * Registered as a privileged, standard, secure scheme with fetch support, so
 * hls.js can XHR it like a normal URL. The handler fetches upstream with the
 * headers the CDN wants, rewrites playlists and serves byte ranges itself.
 */
const crypto = require('node:crypto');
const { CHROME_UA } = require('../core/resolve.js');

const SCHEME = 'yumi-stream';

function registerScheme(protocolModule) {
  protocolModule.registerSchemesAsPrivileged([
    {
      scheme: SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
        corsEnabled: true,
        bypassCSP: false,
      },
    },
  ]);
}

class ProtocolTransport {
  constructor() {
    this.urls = new Map();
    this.texts = new Map();
    this.stats = { requests: 0, bytesOut: 0, byStatus: {}, upstreamMs: [] };
  }

  install(protocolModule) {
    protocolModule.handle(SCHEME, (request) => this.handle(request));
  }

  publish(url, headers = {}, name = 'master.m3u8') {
    const id = crypto.createHash('sha1').update(url).digest('hex').slice(0, 16);
    this.urls.set(id, { url, headers });
    return `${SCHEME}://${id}/${encodeURIComponent(name)}`;
  }

  publishText(text) {
    const id = crypto.createHash('sha1').update(text + Date.now()).digest('hex').slice(0, 16);
    this.texts.set(id, text);
    return `${SCHEME}://${id}/master.m3u8`;
  }

  async handle(request) {
    const url = new URL(request.url);
    const id = url.hostname;
    const synthetic = this.texts.get(id);
    if (synthetic) {
      return new Response(synthetic, {
        status: 200,
        headers: {
          'content-type': 'application/vnd.apple.mpegurl',
          'access-control-allow-origin': '*',
          'cache-control': 'no-store',
        },
      });
    }
    const entry = this.urls.get(id);
    if (!entry) return new Response('unknown stream id', { status: 404 });

    this.stats.requests += 1;
    const upstreamUrl = entry.url;
    const headers = { 'user-agent': CHROME_UA, accept: '*/*', ...entry.headers };
    const range = request.headers.get('range');
    if (range) headers.range = range;

    const started = Date.now();
    let upstream;
    try {
      upstream = await fetch(upstreamUrl, { headers, redirect: 'follow' });
    } catch (err) {
      return new Response(`upstream failed: ${err.message}`, { status: 502 });
    }
    this.stats.upstreamMs.push(Date.now() - started);
    this.stats.byStatus[upstream.status] = (this.stats.byStatus[upstream.status] || 0) + 1;

    if (upstream.status >= 400) {
      return new Response(`upstream ${upstream.status}`, {
        status: upstream.status,
        headers: {
          'content-type': 'text/plain',
          'access-control-allow-origin': '*',
          'x-yumiko-upstream-status': String(upstream.status),
        },
      });
    }

    const type = upstream.headers.get('content-type') || '';
    const isPlaylist =
      /mpegurl/i.test(type) ||
      url.pathname.endsWith('.m3u8') ||
      /\.m3u8(\?|$)/.test(upstreamUrl);

    if (isPlaylist) {
      const text = await upstream.text();
      const rewritten = this.rewritePlaylist(text, upstreamUrl, entry.headers);
      return new Response(rewritten, {
        status: 200,
        headers: {
          'content-type': 'application/vnd.apple.mpegurl',
          'access-control-allow-origin': '*',
          'cache-control': 'no-store',
        },
      });
    }

    const buf = Buffer.from(await upstream.arrayBuffer());
    this.stats.bytesOut += buf.length;
    const out = {
      'content-type': type || 'application/octet-stream',
      'content-length': String(buf.length),
      'accept-ranges': 'bytes',
      'access-control-allow-origin': '*',
      'access-control-expose-headers': 'content-range, content-length, accept-ranges',
    };
    const contentRange = upstream.headers.get('content-range');
    if (contentRange) out['content-range'] = contentRange;
    return new Response(buf, { status: upstream.status === 206 ? 206 : 200, headers: out });
  }

  rewritePlaylist(text, baseUrl, headers) {
    const rewriteUri = (uri) => {
      const abs = new URL(uri, baseUrl).toString();
      const name = new URL(abs).pathname.split('/').pop() || 'seg';
      return this.publish(abs, headers, name);
    };
    return text
      .split(/\r?\n/)
      .map((line) => {
        if (!line) return line;
        if (line.startsWith('#')) {
          return line.replace(/URI="([^"]+)"/g, (_, uri) => `URI="${rewriteUri(uri)}"`);
        }
        return rewriteUri(line.trim());
      })
      .join('\n');
  }

  snapshot() {
    const times = this.stats.upstreamMs.slice().sort((a, b) => a - b);
    return {
      scheme: SCHEME,
      requests: this.stats.requests,
      bytesOut: this.stats.bytesOut,
      byStatus: this.stats.byStatus,
      upstreamMedianMs: times.length ? times[Math.floor(times.length / 2)] : null,
    };
  }
}

module.exports = { SCHEME, registerScheme, ProtocolTransport };
