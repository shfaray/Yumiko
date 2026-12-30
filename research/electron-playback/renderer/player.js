'use strict';
/* global Hls */
/**
 * Player-side half of the experiment.
 *
 * The renderer knows nothing about upstream headers. It receives a URL plus a
 * quality/subtitle list and asks hls.js to play. Everything transport-specific
 * (proxy / protocol / real CDN URL) is a black box behind that URL.
 */

const video = document.getElementById('video');
const logEl = document.getElementById('log');
const statusEl = document.getElementById('status');
const qualityEl = document.getElementById('quality');
const subsEl = document.getElementById('subs');
const transportEl = document.getElementById('transport');
const expiryEl = document.getElementById('expiry');

const log = (msg) => {
  const line = `[${new Date().toISOString().slice(11, 23)}] ${msg}`;
  logEl.textContent += `${line}\n`;
  logEl.scrollTop = logEl.scrollHeight;
};

const metrics = {
  transport: null,
  opacity: null,
  probe: null,
  loadMs: null,
  firstFrameMs: null,
  playMs: null,
  levels: [],
  seeks: [],
  errors: [],
  buffered: null,
  segmentsObserved: 0,
  bitrateEstimate: null,
  currentLevel: null,
};

let hls = null;
let stream = null;
let frameWaiters = [];
const observeFrame = () => {
  if (!video.requestVideoFrameCallback) return;
  video.requestVideoFrameCallback(() => {
    const waiters = frameWaiters;
    frameWaiters = [];
    waiters.forEach((fn) => fn());
  });
};
video.addEventListener('play', observeFrame);

function waitForFrame(timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    if (!video.requestVideoFrameCallback) {
      const t = setTimeout(() => reject(new Error('frame timeout')), timeoutMs);
      video.addEventListener(
        'timeupdate',
        () => {
          clearTimeout(t);
          resolve();
        },
        { once: true }
      );
      return;
    }
    const timer = setTimeout(() => reject(new Error('frame timeout')), timeoutMs);
    frameWaiters.push(() => {
      clearTimeout(timer);
      resolve();
    });
    observeFrame();
  });
}

function describeError(data, context) {
  const detail = {
    type: data?.type,
    details: data?.details,
    fatal: Boolean(data?.fatal),
    reason: data?.reason ?? data?.response?.code ?? String(data?.error ?? ''),
    context,
  };
  const names = {
    1: 'NETWORK_ERROR',
    2: 'MEDIA_ERROR',
    3: 'KEY_SYSTEM',
    4: 'MUX_ERROR',
    5: 'OTHER',
  };
  detail.typeName = names[detail.type] || String(detail.type);
  return detail;
}

function setQualities() {
  qualityEl.innerHTML = '';
  const auto = document.createElement('option');
  auto.value = '-1';
  auto.textContent = 'Авто';
  qualityEl.append(auto);
  metrics.levels.forEach((level, i) => {
    const opt = document.createElement('option');
    opt.value = String(i);
    opt.textContent = level.height ? `${level.height}p` : `#${i}`;
    qualityEl.append(opt);
  });
}

function setSubtitles(subs) {
  subsEl.innerHTML = '';
  const off = document.createElement('option');
  off.value = '-1';
  off.textContent = subs.length ? 'Выкл.' : 'Нет в потоке';
  subsEl.append(off);
  subs.forEach((sub, i) => {
    const opt = document.createElement('option');
    opt.value = String(i);
    opt.textContent = sub.label;
    subsEl.append(opt);
  });
  subsEl.disabled = subs.length === 0;
}

/** Ask the CDN directly, from the renderer, exactly as hls.js would. */
async function crossOriginProbe(url) {
  const started = performance.now();
  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
    const text = await res.text();
    return {
      ok: true,
      status: res.status,
      bytes: text.length,
      head: text.slice(0, 40).replace(/\n/g, ' '),
      ms: Math.round(performance.now() - started),
    };
  } catch (err) {
    return { ok: false, error: String(err), ms: Math.round(performance.now() - started) };
  }
}

async function loadStream() {
  stream = await window.yumiko.getStream();
  metrics.transport = stream.transport;
  metrics.opacity = stream.opacity;
  transportEl.textContent = `${stream.player} · ${stream.transport}`;
  expiryEl.textContent = stream.expiresAt
    ? `ссылка до ${new Date(stream.expiresAt).toLocaleString('ru-RU')}`
    : 'срок ссылки неизвестен';
  log(`resolve: ${stream.id} · ${stream.qualities.length} качеств · ${stream.isMaster ? 'master' : 'media playlists'}`);
  setSubtitles(stream.subtitles ?? []);
  // Subtitles arrive as transport-relative URLs (proxy/protocol), so the
  // renderer never sees an upstream CDN link or its headers either.
  for (const sub of stream.subtitles ?? []) {
    const track = document.createElement('track');
    track.kind = 'subtitles';
    track.label = sub.label;
    track.srclang = sub.lang || 'ru';
    track.src = sub.url;
    video.append(track);
  }

  // Direct mode gets one media playlist per quality: no single URL, no native
  // level switching. Pick the best one so playback is comparable.
  let playUrl = stream.url;
  if (stream.qualityUrls && stream.qualityUrls.length) {
    playUrl = stream.qualityUrls[stream.qualityUrls.length - 1].url;
    log(`direct: выбран ${stream.qualityUrls.at(-1).label} (${stream.qualityUrls.length} отдельных плейлистов)`);
  }

  metrics.probe = await crossOriginProbe(playUrl);

  if (!Hls.isSupported()) {
    log('Hls.isSupported() = false — используем нативный HLS (Safari)');
    video.src = playUrl;
    return;
  }

  hls = new Hls({
    // Prototype defaults, deliberately close to what the real player would use.
    lowLatencyMode: false,
    enableWorker: true,
    backBufferLength: 60,
    maxBufferLength: 30,
  });

  hls.on(Hls.Events.MANIFEST_PARSED, () => {
    metrics.levels = hls.levels.map((l) => ({
      height: l.height,
      width: l.width,
      bitrate: l.bitrate,
      name: l.name ?? null,
    }));
    setQualities();
    log(`manifest: ${hls.levels.length} уровней, ${hls.levels.map((l) => `${l.height}p@${Math.round(l.bitrate / 1000)}k`).join(', ')}`);
  });

  hls.on(Hls.Events.LEVEL_SWITCHED, (_e, data) => {
    metrics.currentLevel = hls.levels[data.level]?.height ?? data.level;
    qualityEl.value = String(data.level);
  });

  hls.on(Hls.Events.FRAG_LOADED, () => {
    metrics.segmentsObserved += 1;
  });

  hls.on(Hls.Events.ERROR, (_e, data) => {
    metrics.errors.push(describeError(data, 'hls'));
    log(`ошибка: ${data.type}/${data.details}${data.fatal ? ' (fatal)' : ''}`);
    if (data.fatal) handleFatal(data);
  });

  const loadStarted = performance.now();
  hls.loadSource(playUrl);
  hls.attachMedia(video);

  // A rendered frame is the honest "first frame", not `canplay`.
  await new Promise((resolve) => {
    hls.once(Hls.Events.MANIFEST_PARSED, resolve);
    hls.once(Hls.Events.ERROR, resolve);
  });
  metrics.loadMs = Math.round(performance.now() - loadStarted);
}

/**
 * A dead signed URL is the expected failure mode: 403 from the CDN, or a
 * manifest that stops loading. The prototype re-resolves once and reports how
 * long it took, which is what the real player would do behind a spinner.
 */
let reResolved = 0;
async function handleFatal(data) {
  const isNetwork = data.type === Hls.ErrorTypes.NETWORK_ERROR;
  if (!isNetwork || reResolved >= 1) {
    statusEl.textContent = 'Поток недоступен. Перерезолв не помог — показываем ошибку с кнопкой.';
    return;
  }
  reResolved += 1;
  statusEl.textContent = 'Ссылка на поток протухла — перерезолвливаем…';
  const started = performance.now();
  try {
    stream = await window.yumiko.getStream();
    metrics.reResolveMs = Math.round(performance.now() - started);
    console.log(`[player] re-resolve ${metrics.reResolveMs}ms`);
    log(`перерезолв за ${metrics.reResolveMs} мс`);
    hls.destroy();
    hls = null;
    await loadStream();
    await video.play();
  } catch (err) {
    statusEl.textContent = `Перерезолв не удался: ${err}`;
  }
}

qualityEl.addEventListener('change', () => {
  if (!hls) return;
  const value = Number(qualityEl.value);
  hls.currentLevel = value;
  log(value < 0 ? 'качество: авто' : `качество: ${hls.levels[value]?.height}p`);
});

subsEl.addEventListener('change', () => {
  const idx = Number(subsEl.value);
  Array.from(video.textTracks).forEach((track, i) => {
    track.mode = i === idx ? 'showing' : 'disabled';
  });
});

document.getElementById('reload').addEventListener('click', () => {
  reResolved = 0;
  if (hls) {
    hls.destroy();
    hls = null;
  }
  loadStream().then(() => video.play());
});

document.querySelectorAll('[data-seek]').forEach((btn) => {
  btn.addEventListener('click', () => seekTo(Number(btn.dataset.seek)));
});

async function seekTo(seconds) {
  const started = performance.now();
  const before = video.currentTime;
  video.currentTime = seconds;
  await new Promise((resolve) => video.addEventListener('seeked', resolve, { once: true }));
  const seekEventMs = Math.round(performance.now() - started);
  let frameMs = null;
  try {
    await waitForFrame(20000);
    frameMs = Math.round(performance.now() - started);
  } catch (_) {
    /* keep null */
  }
  const entry = { from: Number(before.toFixed(2)), to: seconds, seekEventMs, frameMs };
  metrics.seeks.push(entry);
  log(`seek ${entry.from} → ${seconds}: seeked ${seekEventMs} мс, кадр ${frameMs ?? '—'} мс`);
  return entry;
}

function bufferedReport() {
  const ranges = [];
  for (let i = 0; i < video.buffered.length; i += 1) {
    ranges.push([Number(video.buffered.start(i).toFixed(1)), Number(video.buffered.end(i).toFixed(1))]);
  }
  return {
    ranges,
    totalSeconds: Number(ranges.reduce((sum, [a, b]) => sum + (b - a), 0).toFixed(1)),
    currentTime: Number(video.currentTime.toFixed(1)),
    duration: Number.isFinite(video.duration) ? Number(video.duration.toFixed(1)) : null,
    readyState: video.readyState,
  };
}

/**
 * Scripted run for `--bench`: play, wait for a real frame, seek around, report.
 */
window.__bench = async function bench() {
  await ready;
  statusEl.textContent = 'bench: старт';
  const playStarted = performance.now();
  try {
    await video.play();
  } catch (err) {
    metrics.errors.push({ type: 'PLAY_REJECTED', reason: String(err) });
  }
  try {
    await waitForFrame(25000);
    metrics.firstFrameMs = Math.round(performance.now() - playStarted);
  } catch (err) {
    metrics.firstFrameMs = null;
    metrics.errors.push({ type: 'FIRST_FRAME_TIMEOUT', reason: String(err) });
  }
  metrics.playMs = metrics.firstFrameMs;

  // Nothing rendered: seeking a dead stream only wastes a minute of timeouts.
  if (metrics.firstFrameMs === null) {
    metrics.aborted = 'no first frame';
    metrics.bufferedFinal = bufferedReport();
    statusEl.textContent = 'bench: поток не играет';
    return metrics;
  }

  await new Promise((r) => setTimeout(r, 4000));
  metrics.bufferedAfterStart = bufferedReport();

  const target = Math.min(300, Math.max(30, (video.duration || 1400) * 0.25));
  await seekTo(target);
  await new Promise((r) => setTimeout(r, 2000));
  metrics.bufferedAfterSeek1 = bufferedReport();

  const far = Math.min(900, Math.max(60, (video.duration || 1400) * 0.7));
  await seekTo(far);
  await new Promise((r) => setTimeout(r, 2000));
  metrics.bufferedAfterSeek2 = bufferedReport();

  // Back to a previously visited point: shows whether segments are cached.
  await seekTo(target);
  await new Promise((r) => setTimeout(r, 1000));

  // Quality switching: which level wins, how long the switch takes and what
  // the decoder actually gets (Kodik's declared key can lie).
  metrics.switches = [];
  if (hls && hls.levels.length > 1) {
    for (let i = 0; i < hls.levels.length; i += 1) {
      const level = hls.levels[i];
      const started = performance.now();
      const switched = new Promise((resolve) => hls.once(Hls.Events.LEVEL_SWITCHED, resolve));
      hls.currentLevel = i;
      await Promise.race([switched, new Promise((r) => setTimeout(r, 8000))]);
      await new Promise((r) => setTimeout(r, 1500));
      metrics.switches.push({
        index: i,
        declared: level.name || `${level.height}p`,
        playlistHeight: level.height || null,
        realHeight: video.videoHeight || null,
        realWidth: video.videoWidth || null,
        ms: Math.round(performance.now() - started),
      });
      log(`уровень ${i} (${level.name || level.height}) → кадр ${video.videoWidth}x${video.videoHeight}`);
    }
    hls.currentLevel = -1;
  }

  metrics.duration = Number.isFinite(video.duration) ? Number(video.duration.toFixed(1)) : null;
  metrics.videoWidth = video.videoWidth;
  metrics.videoHeight = video.videoHeight;
  metrics.bitrateEstimate = hls?.bandwidthEstimate ?? null;
  metrics.currentLevel = hls?.levels?.[hls.currentLevel]?.height ?? null;
  metrics.bufferedFinal = bufferedReport();
  metrics.transport = stream?.transport ?? null;

  const tracks = Array.from(video.textTracks);
  if (tracks.length) {
    tracks[0].mode = 'showing';
    await new Promise((r) => setTimeout(r, 1200));
    metrics.subtitles = tracks.map((t) => ({
      label: t.label,
      language: t.language,
      mode: t.mode,
      cues: t.cues ? t.cues.length : null,
      activeText: t.activeCues?.[0]?.text ?? null,
    }));
  } else {
    metrics.subtitles = [];
  }

  statusEl.textContent = 'bench: готово';
  return metrics;
};

const ready = loadStream()
  .then(() => log('stream загружен'))
  .catch((err) => {
    log(`не удалось загрузить поток: ${err}`);
    throw err;
  });
