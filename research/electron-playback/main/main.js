'use strict';
/**
 * Research prototype: play a third-party HLS stream in Electron without
 * `webSecurity: false`.
 *
 * Transports selectable from the CLI:
 *   --transport=direct            renderer loads the real signed URL (baseline)
 *   --transport=webrequest        main spoofs request headers via webRequest
 *   --transport=webrequest-cors   + main injects Access-Control-Allow-Origin
 *   --transport=proxy             local HTTP proxy on 127.0.0.1 (recommended)
 *   --transport=protocol          yumi-stream:// custom protocol
 *
 * Bench mode (adds --bench) loads the episode, plays it, seeks and prints JSON.
 */
const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow, protocol, session, ipcMain, net } = require('electron');

const { fetchVideos, resolveKodik, resolveCvh, parseMasterPlaylist, CHROME_UA } = require('../core/resolve.js');
const { StreamProxy } = require('./proxy.js');
const { ProtocolTransport, registerScheme, SCHEME } = require('./protocol.js');

// --- CLI -------------------------------------------------------------------
const argv = process.argv.slice(2);
const flag = (name, dflt) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  if (hit) return hit.slice(name.length + 3);
  return argv.includes(`--${name}`) ? true : dflt;
};
const OPTIONS = {
  anime: String(flag('anime', '21747')),
  episode: String(flag('episode', '1')),
  player: String(flag('player', 'kodik')), // kodik | cvh
  transport: String(flag('transport', 'proxy')),
  bench: Boolean(flag('bench', false)),
  breakUrl: Boolean(flag('break-url', false)),
  subsDemo: Boolean(flag('subs-demo', false)),
  // Deliberately insecure, only to demonstrate why the option is rejected.
  insecure: Boolean(flag('insecure', false)),
  seconds: Number(flag('seconds', 30)),
  seekTo: Number(flag('seek-to', 300)),
};
const HERE = __dirname;
const ROOT = path.resolve(HERE, '..');

// Must run before `ready`.
registerScheme(protocol);
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true },
  },
]);

const proxyTransport = new StreamProxy();
let demoSubtitles = [];
const protocolTransport = new ProtocolTransport();

/** app://yumiko/... -> files in this prototype */
function installAppProtocol() {
  protocol.handle('app', async (request) => {
    const url = new URL(request.url);
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/' || rel === '') rel = '/renderer/index.html';
    const file = path.join(ROOT, rel);
    if (!file.startsWith(ROOT)) return new Response('forbidden', { status: 403 });
    if (!fs.existsSync(file)) return new Response('not found', { status: 404 });
    const ext = path.extname(file);
    const types = {
      '.html': 'text/html',
      '.js': 'text/javascript',
      '.mjs': 'text/javascript',
      '.css': 'text/css',
      '.json': 'application/json',
      '.wasm': 'application/wasm',
      '.svg': 'image/svg+xml',
    };
    return new Response(fs.readFileSync(file), {
      status: 200,
      headers: { 'content-type': types[ext] || 'application/octet-stream' },
    });
  });
}

// --- resolve ---------------------------------------------------------------
async function resolveStream() {
  const videos = await fetchVideos(OPTIONS.anime);
  const row = videos.find(
    (v) => v.episode === OPTIONS.episode && v.playerId === (OPTIONS.player === 'cvh' ? 3 : 4)
  );
  if (!row) throw new Error(`no ${OPTIONS.player} stream for anime ${OPTIONS.anime} ep ${OPTIONS.episode}`);

  const resolved = OPTIONS.player === 'cvh' ? await resolveCvh(row.iframeUrl) : await resolveKodik(row.iframeUrl);
  resolved.dubbing = row.dubbing;
  resolved.episode = row.episode;
  resolved.animeId = OPTIONS.anime;
  resolved.durationHint = row.duration;

  if (resolved.masterUrl && resolved.qualities.length === 0) {
    const master = await fetch(resolved.masterUrl, { headers: { 'user-agent': CHROME_UA } });
    const text = await master.text();
    resolved.qualities = parseMasterPlaylist(text, resolved.masterUrl);
  }
  return resolved;
}

/** Build the opaque, renderer-facing view + the technical URL for a transport. */
let viewBuilds = 0;

/** Simulate a dead signature so the 403 -> re-resolve path can be measured. */
function maybeBreakUrl(url) {
  if (!OPTIONS.breakUrl || viewBuilds !== 1) return url;
  if (OPTIONS.player === 'kodik') {
    return url.replace(/([0-9a-f]{4}):(\d{10})/, (_m, hex, sig) => `${hex.slice(0, 3)}${hex[3] === 'a' ? 'b' : 'a'}:${sig}`);
  }
  const u = new URL(url);
  if (u.searchParams.has('sig')) {
    const sig = u.searchParams.get('sig');
    u.searchParams.set('sig', `${sig.slice(0, -1)}${sig.endsWith('A') ? 'B' : 'A'}`);
  }
  return u.toString();
}

function buildTransportView(resolved, transport) {
  viewBuilds += 1;
  const upstreamHeaders = resolved.player === 'cvh' ? {} : {};
  const qualities = resolved.qualities.map((q) => ({
    label: q.label,
    height: q.height,
    bandwidth: q.bandwidth ?? null,
  }));

  if (transport === 'direct') {
    return {
      url: resolved.masterUrl ?? resolved.qualities.at(-1).url,
      qualityUrls: resolved.masterUrl ? null : resolved.qualities.map((q) => ({ label: q.label, url: q.url })),
      opaque: false,
    };
  }

  if (transport === 'proxy' || transport === 'protocol') {
    const t = transport === 'proxy' ? proxyTransport : protocolTransport;
    if (resolved.masterUrl) {
      const master = maybeBreakUrl(resolved.masterUrl);
      return { url: t.publish(master, upstreamHeaders, 'master.m3u8'), opaque: true };
    }
    // Kodik: one media playlist per quality. Build a synthetic master so the
    // renderer still gets a single opaque URL and hls.js owns level switching.
    const lines = ['#EXTM3U', '#EXT-X-VERSION:3'];
    for (const q of resolved.qualities) {
      const mediaUrl = t.publish(maybeBreakUrl(q.url), upstreamHeaders, `${q.height}.m3u8`);
      // Kodik's quality key is not the real resolution (a `720` key can be
      // 854x480), so the synthetic master carries the key as NAME only and the
      // UI shows video.videoHeight once the level is actually playing.
      lines.push(
        `#EXT-X-STREAM-INF:BANDWIDTH=${q.bandwidth || q.height * 5000},NAME="${q.label}"`
      );
      lines.push(mediaUrl);
    }
    return { url: t.publishText(lines.join('\n')), opaque: true, syntheticMaster: true };
  }

  // webRequest modes: renderer gets the real URL, main rewrites headers.
  return {
    url: resolved.masterUrl ?? resolved.qualities.at(-1).url,
    qualityUrls: resolved.masterUrl ? null : resolved.qualities.map((q) => ({ label: q.label, url: q.url })),
    opaque: false,
  };
}

function installWebRequestHeaders(mode) {
  const ses = session.defaultSession;
  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    const headers = { ...details.requestHeaders };
    const host = (() => {
      try {
        return new URL(details.url).hostname;
      } catch (_) {
        return '';
      }
    })();
    const cdn = /okcdn\.ru|vkuser\.net|solodcdn\.com|userplay\.live|tut-video\.net/.test(host);
    if (cdn) {
      headers['User-Agent'] = CHROME_UA;
      headers['Referer'] = 'https://ru.yummyani.me/';
      // OK.ru CDN answers 400 to any request that carries a foreign Origin
      // (including app://yumiko and http://127.0.0.1). Measured: stripping it
      // is the difference between 400 and 200 on every media segment.
      if (mode === 'webrequest-cors') {
        for (const key of Object.keys(headers)) {
          if (key.toLowerCase() === 'origin') delete headers[key];
        }
      }
    }
    callback({ requestHeaders: headers });
  });

  if (mode === 'webrequest-cors') {
    ses.webRequest.onHeadersReceived((details, callback) => {
      const responseHeaders = { ...details.responseHeaders };
      const lower = Object.fromEntries(Object.keys(responseHeaders).map((k) => [k.toLowerCase(), k]));
      responseHeaders[lower['access-control-allow-origin'] || 'Access-Control-Allow-Origin'] = ['*'];
      responseHeaders[lower['access-control-allow-headers'] || 'Access-Control-Allow-Headers'] = ['*'];
      responseHeaders[lower['access-control-expose-headers'] || 'Access-Control-Expose-Headers'] = ['*'];
      callback({ responseHeaders });
    });
  }
}

// --- window ----------------------------------------------------------------
let win = null;
let currentView = null;

async function createWindow(resolved, transport) {
  win = new BrowserWindow({
    width: 960,
    height: 640,
    show: !OPTIONS.bench,
    backgroundColor: '#101014',
    webPreferences: {
      preload: path.join(HERE, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // webSecurity stays on: that is the whole point of the exercise.
      // `--insecure` exists only to prove that turning it off does not help.
      webSecurity: !OPTIONS.insecure,
    },
  });

  win.webContents.on('console-message', (event) => {
    if (process.env.YUMIKO_VERBOSE || event.level === 'error') {
      console.log(`[renderer:${event.level}] ${event.message}`);
    }
  });

  await win.loadURL('app://yumiko/renderer/index.html');
  return win;
}

async function runBench() {
  const result = await win.webContents.executeJavaScript('window.__bench()', true);
  const transportStats =
    OPTIONS.transport === 'proxy'
      ? proxyTransport.snapshot()
      : OPTIONS.transport === 'protocol'
        ? protocolTransport.snapshot()
        : null;
  console.log('BENCH_RESULT ' + JSON.stringify({ result, transportStats }, null, 2));
}

app.whenReady().then(async () => {
  installAppProtocol();
  protocolTransport.install(protocol);
  if (OPTIONS.transport === 'proxy' || OPTIONS.transport === 'protocol') {
    await proxyTransport.start();
  }
  if (OPTIONS.transport.startsWith('webrequest')) installWebRequestHeaders(OPTIONS.transport);

  if (OPTIONS.subsDemo) {
    // Synthetic WebVTT: proves the <track> path in Electron without depending on
    // an Alloha stream (the only hosting player that ships real subtitles).
    const vtt = [
      'WEBVTT',
      '',
      '00:00:01.000 --> 00:00:30.000',
      'Демо-субтитр: проверка WebVTT-дорожки в Electron',
      '',
      '00:00:31.000 --> 00:01:00.000',
      'Вторая реплика демо-дорожки',
      '',
    ].join('\n');
    demoSubtitles = [
      {
        id: 'demo',
        label: 'Демо WebVTT',
        lang: 'ru',
        url: proxyTransport.publishRaw(vtt, 'text/vtt', 'demo.vtt'),
      },
    ];
  }

  let resolved;
  try {
    resolved = await resolveStream();
  } catch (err) {
    console.error('RESOLVE_FAILED', err.message);
    app.exit(2);
    return;
  }

  currentView = buildTransportView(resolved, OPTIONS.transport);
  let streamCalls = 0;
  ipcMain.handle('stream:get', async () => {
    streamCalls += 1;
    // Every call after the first is a re-resolve, exactly what the player does
    // when a signed URL dies mid-episode.
    if (streamCalls > 1) {
      const fresh = await resolveStream();
      Object.assign(resolved, fresh);
      currentView = buildTransportView(resolved, OPTIONS.transport);
    }
    return {
      ...buildStreamDescriptor(resolved),
      url: currentView.url,
      qualityUrls: currentView.qualityUrls ?? null,
      transport: OPTIONS.transport,
      opacity: currentView.opaque,
    };
  });

  await createWindow(resolved, OPTIONS.transport);

  if (OPTIONS.bench) {
    try {
      await runBench();
    } catch (err) {
      console.error('BENCH_FAILED', err);
    }
    proxyTransport.stop();
    app.exit(0);
  }
});

/** The proposed `stream.resolve` contract, renderer-facing. */
function buildStreamDescriptor(resolved) {
  return {
    id: `${resolved.player}:${resolved.animeId}:${resolved.episode}`,
    playerId: resolved.playerId,
    player: resolved.player,
    kind: 'hls',
    isMaster: Boolean(resolved.masterUrl),
    qualities: resolved.qualities.map((q) => ({
      id: q.height ? `${q.height}p` : q.label,
      label: q.label,
      height: q.height,
      bandwidth: q.bandwidth ?? null,
    })),
    subtitles: demoSubtitles,
    audio: [{ id: 'default', label: resolved.dubbing || 'оригинал', default: true, kind: 'muxed' }],
    dub: resolved.dubbing,
    episode: resolved.episode,
    expiresAt: resolved.expiresAt,
    resolvedAt: Date.now(),
    durationHint: resolved.durationHint,
  };
}

app.on('window-all-closed', () => app.quit());
