#!/usr/bin/env node
// HLS downloader prototype for Yumiko research ticket #4.
// Zero runtime dependencies. Node >= 20 (global fetch).
//
// Features: master/media playlist, variant selection by height, EXT-X-BYTERANGE,
// EXT-X-KEY (AES-128), EXT-X-MAP (fMP4 init), resumable downloads, bounded
// concurrency, retry with backoff + Retry-After, JSON-lines progress, SIGINT cancel.
//
// Usage:
//   node hls-download.mjs --url <playlist.m3u8> --out <dir> [--height 720] \
//     [--concurrency 4] [--retries 5] [--mux ffmpeg|muxjs|none] [--keep-segments]
//
// Output (inside <dir>):
//   playlist.m3u8   resolved media playlist (snapshot, for reproducibility)
//   segments/       downloaded (and decrypted) segments
//   state.json      resume/progress state
//   episode.mp4     muxed result (unless --mux none)

import { createDecipheriv } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";

const argv = parseArgs(process.argv.slice(2));
if (!argv.url || !argv.out) {
  console.error("usage: node hls-download.mjs --url <playlist.m3u8> --out <dir> [--height 720]");
  process.exit(2);
}
const opts = {
  url: argv.url,
  out: path.resolve(argv.out),
  height: argv.height ? Number(argv.height) : null,
  maxHeight: argv["max-height"] ? Number(argv["max-height"]) : null,
  concurrency: Number(argv.concurrency ?? 4),
  retries: Number(argv.retries ?? 5),
  mux: argv.mux ?? "ffmpeg",
  keepSegments: argv["keep-segments"] === "true" || argv["keep-segments"] === true,
  userAgent: argv["user-agent"] ?? "Mozilla/5.0 (X11; Linux x86_64) YumikoResearch/0.1",
  referer: argv.referer ?? null,
  quiet: argv.quiet === "true" || argv.quiet === true,
};

const startedAt = Date.now();
const log = (...a) => {
  if (!opts.quiet) console.error("[hls]", ...a);
};
const emit = (obj) => process.stdout.write(JSON.stringify(obj) + "\n");

await mkdir(opts.out, { recursive: true });
const segmentsDir = path.join(opts.out, "segments");
await mkdir(segmentsDir, { recursive: true });
const statePath = path.join(opts.out, "state.json");

main().catch((err) => {
  emit({ type: "error", message: String(err?.stack ?? err) });
  process.exit(1);
});

async function main() {
  // ---------- 1. resolve playlist ----------
  const first = await fetchText(opts.url, { signal: undefined });
  let mediaUrl = opts.url;
  let mediaText = first;
  let variant = null;
  if (isMaster(first)) {
    const variants = parseMaster(first, opts.url);
    variant = pickVariant(variants, opts);
    if (!variant) throw new Error(`no variant matches height=${opts.height ?? "-"}`);
    mediaUrl = variant.uri;
    log(`variant: ${variant.height ?? "?"}p ${Math.round((variant.bandwidth ?? 0) / 1000)}kbps ${mediaUrl}`);
    mediaText = await fetchText(mediaUrl);
  }
  const playlist = parseMedia(mediaText, mediaUrl);
  await writeFile(path.join(opts.out, "playlist.m3u8"), mediaText);
  log(`segments: ${playlist.segments.length}, duration: ${playlist.duration.toFixed(1)}s, keys: ${playlist.keyCount}, map: ${playlist.map ? "yes" : "no"}`);

  // ---------- 2. resume state ----------
  const state = await loadState(statePath, {
    url: opts.url,
    mediaUrl,
    height: variant?.height ?? null,
    duration: playlist.duration,
    segmentCount: playlist.segments.length,
    completed: [],
    bytes: 0,
    createdAt: new Date().toISOString(),
  });
  const completed = new Set(state.completed);
  state.estimatedBytes =
    state.estimatedBytes ||
    (variant?.bandwidth ? Math.round((variant.bandwidth / 8) * playlist.duration) : 0);

  // ---------- 3. download ----------
  const keyCache = new Map();
  const initSegment = playlist.map ? await downloadInit(playlist, keyCache) : null;
  if (initSegment) await writeFile(path.join(segmentsDir, "init.mp4"), initSegment);

  let bytesDone = state.bytes ?? 0;
  let secondsDone = playlist.segments
    .filter((_, i) => completed.has(i))
    .reduce((s, seg) => s + seg.duration, 0);
  let index = 0;
  let active = 0;
  let failed = 0;
  let lastEmit = 0;
  let cancelled = false;

  const abort = new AbortController();
  const onSigint = () => {
    cancelled = true;
    abort.abort();
  };
  process.on("SIGINT", onSigint);
  process.on("SIGTERM", onSigint);

  const progress = (force = false) => {
    const now = Date.now();
    if (!force && now - lastEmit < 500) return;
    lastEmit = now;
    const done = completed.size;
    const elapsed = (now - startedAt) / 1000;
    const bytesPerSec = elapsed > 0 ? bytesDone / elapsed : 0;
    // Refine the size estimate from what we actually see on the wire.
    if (secondsDone > 30) {
      state.estimatedBytes = Math.round((bytesDone / secondsDone) * playlist.duration);
    }
    emit({
      type: "progress",
      segmentsDone: done,
      segmentsTotal: playlist.segments.length,
      percent: +((done / playlist.segments.length) * 100).toFixed(1),
      // Percent by time is a better proxy for "watchable" than by segment count.
      secondsDone: +secondsDone.toFixed(1),
      duration: +playlist.duration.toFixed(1),
      bytesDone,
      estimatedBytes: state.estimatedBytes,
      bytesPerSec: Math.round(bytesPerSec),
      etaSec:
        bytesPerSec > 0 && state.estimatedBytes > bytesDone
          ? Math.round((state.estimatedBytes - bytesDone) / bytesPerSec)
          : null,
    });
    writeState(statePath, state).catch(() => {});
  };

  async function worker() {
    while (!cancelled) {
      const i = index++;
      if (i >= playlist.segments.length) return;
      if (completed.has(i)) continue;
      const seg = playlist.segments[i];
      try {
        const data = await downloadSegment(seg, i, keyCache, playlist);
        const file = path.join(segmentsDir, segName(i, seg, playlist));
        const tmp = file + ".part";
        await writeFile(tmp, data);
        await rename(tmp, file);
        completed.add(i);
        state.completed.push(i);
        bytesDone += data.length;
        secondsDone += seg.duration;
        state.bytes = bytesDone;
        progress();
      } catch (err) {
        if (cancelled) return;
        failed++;
        emit({ type: "segment-error", index: i, message: String(err?.message ?? err) });
        // Retry the same index in this worker: a missing segment is fatal for the episode.
        if (failed > playlist.segments.length) throw err;
        index = Math.min(index, i);
        await sleep(1000 + Math.random() * 1000);
      }
    }
  }

  await Promise.all(Array.from({ length: opts.concurrency }, worker));
  progress(true);
  await sleep(50); // let the last state write finish
  process.off("SIGINT", onSigint);

  if (cancelled) {
    log(`cancelled after ${completed.size}/${playlist.segments.length} segments; state saved for resume`);
    emit({ type: "cancelled", segmentsDone: completed.size, segmentsTotal: playlist.segments.length });
    process.exit(130);
  }
  if (failed) throw new Error(`${failed} segment(s) failed permanently`);

  log(`downloaded ${playlist.segments.length} segments, ${(bytesDone / 1048576).toFixed(1)} MiB in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`);

  // ---------- 4. mux ----------
  const outFile = path.join(opts.out, "episode.mp4");
  const muxStarted = Date.now();
  if (opts.mux === "ffmpeg") {
    await muxWithFfmpeg(playlist, segmentsDir, outFile, {
      userAgent: opts.userAgent,
      referer: opts.referer,
    });
  } else if (opts.mux === "muxjs") {
    await muxWithMuxjs(playlist, segmentsDir, outFile);
  } else if (opts.mux === "concat") {
    await concatInitAndSegments(playlist, segmentsDir, outFile);
  } else {
    log("--mux none: keeping raw segments only");
  }
  if (opts.mux !== "none") {
    const size = (await stat(outFile)).size;
    emit({
      type: "muxed",
      file: outFile,
      bytes: size,
      muxMs: Date.now() - muxStarted,
      totalMs: Date.now() - startedAt,
    });
    if (!opts.keepSegments) {
      const { rm } = await import("node:fs/promises");
      await rm(segmentsDir, { recursive: true, force: true });
    }
  }
  emit({ type: "done", file: opts.mux === "none" ? null : outFile, bytes: bytesDone });
}

// --------------------------------------------------------------------------
// playlist parsing
// --------------------------------------------------------------------------

const isMaster = (text) => /#EXT-X-STREAM-INF:/.test(text);

function parseAttrs(line) {
  // KEY=VALUE pairs, values may be quoted.
  const out = {};
  const re = /([A-Z0-9-]+)=("[^"]*"|[^,]*)/g;
  let m;
  while ((m = re.exec(line))) {
    out[m[1]] = m[2].startsWith('"') ? m[2].slice(1, -1) : m[2];
  }
  return out;
}

function parseMaster(text, baseUrl) {
  const lines = text.split(/\r?\n/);
  const variants = [];
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith("#EXT-X-STREAM-INF:")) continue;
    const attrs = parseAttrs(lines[i].slice("#EXT-X-STREAM-INF:".length));
    let j = i + 1;
    while (j < lines.length && (!lines[j] || lines[j].startsWith("#"))) j++;
    if (!lines[j]) continue;
    const [w, h] = (attrs.RESOLUTION ?? "").split("x").map(Number);
    variants.push({
      uri: new URL(lines[j].trim(), baseUrl).href,
      bandwidth: Number(attrs.BANDWIDTH ?? 0),
      averageBandwidth: Number(attrs["AVERAGE-BANDWIDTH"] ?? 0),
      width: w || null,
      height: h || null,
      codecs: attrs.CODECS ?? null,
      audioGroup: attrs.AUDIO ?? null,
    });
    i = j;
  }
  return variants;
}

function pickVariant(variants, o) {
  const byHeight = variants.filter((v) => v.height);
  if (o.height) {
    const exact = byHeight.filter((v) => v.height === o.height);
    if (exact.length) return exact.sort((a, b) => b.bandwidth - a.bandwidth)[0];
    const lower = byHeight.filter((v) => v.height <= o.height).sort((a, b) => b.height - a.height);
    if (lower.length) return lower[0];
  }
  if (o.maxHeight) {
    const capped = byHeight.filter((v) => v.height <= o.maxHeight).sort((a, b) => b.height - a.height);
    if (capped.length) return capped[0];
  }
  // default: highest bandwidth with a resolution
  return byHeight.sort((a, b) => b.bandwidth - a.bandwidth)[0] ?? variants[0];
}

function parseMedia(text, baseUrl) {
  const lines = text.split(/\r?\n/);
  const segments = [];
  let duration = 0;
  let key = null; // current EXT-X-KEY
  let map = null; // current EXT-X-MAP
  let seq = 0;
  let keyCount = 0;
  let targetDuration = 6;
  let pendingDur = null;
  let pendingRange = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (line.startsWith("#EXT-X-TARGETDURATION:")) targetDuration = Number(line.split(":")[1]);
    else if (line.startsWith("#EXT-X-MEDIA-SEQUENCE:")) seq = Number(line.split(":")[1]);
    else if (line.startsWith("#EXT-X-KEY:")) {
      const a = parseAttrs(line.slice("#EXT-X-KEY:".length));
      keyCount++;
      key = a.METHOD && a.METHOD !== "NONE"
        ? { method: a.METHOD, uri: new URL(a.URI, baseUrl).href, iv: a.IV ?? null, keyformat: a.KEYFORMAT ?? null }
        : null;
    } else if (line.startsWith("#EXT-X-MAP:")) {
      const a = parseAttrs(line.slice("#EXT-X-MAP:".length));
      map = { uri: new URL(a.URI, baseUrl).href, range: parseRange(a.BYTERANGE) };
    } else if (line.startsWith("#EXTINF:")) {
      pendingDur = Number(line.slice("#EXTINF:".length).split(",")[0]);
    } else if (line.startsWith("#EXT-X-BYTERANGE:")) {
      pendingRange = parseRange(line.split(":")[1]);
    } else if (!line.startsWith("#")) {
      const dur = pendingDur ?? targetDuration;
      segments.push({
        uri: new URL(line, baseUrl).href,
        duration: dur,
        seq,
        key,
        map,
        range: pendingRange,
      });
      duration += dur;
      seq++;
      pendingDur = null;
      pendingRange = null;
    }
  }
  return {
    segments,
    duration,
    targetDuration,
    keyCount,
    map: segments.find((s) => s.map)?.map ?? null,
  };
}

function parseRange(v) {
  if (!v) return null;
  const [len, off] = v.split("@");
  return { length: Number(len), offset: off ? Number(off) : 0 };
}

// --------------------------------------------------------------------------
// network
// --------------------------------------------------------------------------

function headers(extra = {}) {
  const h = { "user-agent": opts.userAgent, accept: "*/*", ...extra };
  if (opts.referer) h.referer = opts.referer;
  return h;
}

async function fetchText(url) {
  const r = await fetchWithRetry(url, {}, 3);
  if (!r.ok) throw new Error(`${r.status} ${r.statusText} for ${url}`);
  return r.text();
}

async function fetchWithRetry(url, { range, signal } = {}, attempts = opts.retries) {
  let lastErr;
  for (let attempt = 0; attempt <= attempts; attempt++) {
    try {
      const h = headers(range ? { range: `bytes=${range.offset}-${range.offset + range.length - 1}` } : {});
      const r = await fetch(url, { headers: h, redirect: "follow", signal });
      if (r.status === 429 || r.status >= 500) {
        const retryAfter = Number(r.headers.get("retry-after"));
        throw Object.assign(new Error(`HTTP ${r.status}`), { retryAfter: Number.isFinite(retryAfter) ? retryAfter * 1000 : null });
      }
      if (!r.ok) throw new Error(`HTTP ${r.status} ${r.statusText}`);
      return r;
    } catch (err) {
      lastErr = err;
      if (signal?.aborted) throw err;
      try { err?.body?.cancel?.(); } catch {}
      const backoff = err.retryAfter ?? Math.min(15_000, 500 * 2 ** attempt);
      await sleep(backoff + Math.random() * 300);
    }
  }
  throw lastErr;
}

async function downloadSegment(seg, index, keyCache, playlist) {
  const r = await fetchWithRetry(seg.uri, { range: seg.range, signal: undefined });
  let buf = Buffer.from(await r.arrayBuffer());
  if (seg.range && buf.length !== seg.range.length) {
    throw new Error(`short byte-range body: ${buf.length}/${seg.range.length}`);
  }
  if (seg.key) buf = await decrypt(buf, seg.key, seg.seq, keyCache);
  return buf;
}

async function downloadInit(playlist, keyCache) {
  const map = playlist.map;
  const r = await fetchWithRetry(map.uri, { range: map.range });
  let buf = Buffer.from(await r.arrayBuffer());
  // EXT-X-KEY does not apply to EXT-X-MAP.
  return buf;
}

async function decrypt(buf, key, seq, keyCache) {
  if (key.method !== "AES-128") throw new Error(`unsupported key method ${key.method}`);
  if (key.keyformat) throw new Error(`unsupported KEYFORMAT ${key.keyformat}`);
  let keyBytes = keyCache.get(key.uri);
  if (!keyBytes) {
    const r = await fetchWithRetry(key.uri);
    keyBytes = Buffer.from(await r.arrayBuffer());
    if (keyBytes.length !== 16) throw new Error(`AES-128 key must be 16 bytes, got ${keyBytes.length}`);
    keyCache.set(key.uri, keyBytes);
  }
  const iv = key.iv ? parseIv(key.iv) : sequenceIv(seq);
  const d = createDecipheriv("aes-128-cbc", keyBytes, iv);
  d.setAutoPadding(true);
  return Buffer.concat([d.update(buf), d.final()]);
}

const parseIv = (v) => {
  const hex = v.replace(/^0x/i, "").padStart(32, "0");
  return Buffer.from(hex, "hex");
};
const sequenceIv = (seq) => {
  const iv = Buffer.alloc(16);
  iv.writeUInt32BE(seq >>> 0, 12);
  return iv;
};

// --------------------------------------------------------------------------
// state / progress
// --------------------------------------------------------------------------

async function loadState(file, init) {
  if (!existsSync(file)) return { ...init, estimatedBytes: 0 };
  try {
    const s = JSON.parse(await readFile(file, "utf8"));
    if (s.url !== init.url || s.mediaUrl !== init.mediaUrl || s.segmentCount !== init.segmentCount) {
      log("state does not match playlist, starting over");
      return { ...init, estimatedBytes: 0 };
    }
    log(`resuming: ${s.completed.length}/${s.segmentCount} segments already on disk`);
    return { ...s, estimatedBytes: s.estimatedBytes ?? 0 };
  } catch {
    return { ...init, estimatedBytes: 0 };
  }
}

async function writeState(file, state) {
  // Atomic-ish: a half-written state.json must never break resume.
  await writeFile(file + ".tmp", JSON.stringify(state, null, 1));
  await rename(file + ".tmp", file);
}

function segName(i, seg, playlist) {
  const ext = playlist.map ? "m4s" : "ts";
  return `${String(i).padStart(5, "0")}.${ext}`;
}

// --------------------------------------------------------------------------
// mux
// --------------------------------------------------------------------------

async function muxWithFfmpeg(playlist, segmentsDir, outFile, ctx) {
  const { readdir, writeFile: wf } = await import("node:fs/promises");
  const files = (await readdir(segmentsDir)).filter((f) => /\.(ts|m4s)$/.test(f)).sort();
  const list = files.map((f) => `file '${path.join(segmentsDir, f)}'`).join("\n");
  const listFile = path.join(segmentsDir, "concat.txt");
  await wf(listFile, list + "\n");
  const isFmp4 = playlist.map != null;
  const args = isFmp4
    ? ["-f", "concat", "-safe", "0", "-i", listFile, "-c", "copy", "-movflags", "+faststart", "-y", outFile]
    : [
        "-f", "concat", "-safe", "0", "-i", listFile,
        "-c", "copy", "-bsf:a", "aac_adtstoasc",
        "-movflags", "+faststart", "-y", outFile,
      ];
  log("ffmpeg", args.join(" "));
  const t0 = Date.now();
  await run("ffmpeg", ["-hide_banner", "-loglevel", "error", ...args]);
  log(`ffmpeg mux took ${Date.now() - t0}ms`);
}

async function concatInitAndSegments(playlist, segmentsDir, outFile) {
  // For fMP4 HLS (EXT-X-MAP) no remuxing is needed: init + fragments already form
  // a valid fragmented MP4. Streamed to disk so memory stays flat.
  const { createReadStream, createWriteStream, readdirSync } = await import("node:fs");
  const { pipeline } = await import("node:stream/promises");
  const files = readdirSync(segmentsDir).filter((f) => /\.m4s$/.test(f)).sort();
  const out = createWriteStream(outFile);
  await pipeline(createReadStream(path.join(segmentsDir, "init.mp4")), out, { end: false });
  for (const f of files) {
    await pipeline(createReadStream(path.join(segmentsDir, f)), out, { end: false });
  }
  await new Promise((r) => out.end(r));
}

async function muxWithMuxjs(playlist, segmentsDir, outFile) {
  // TS -> fragmented MP4 with mux.js, written incrementally (no 400 MB buffers).
  const { readFile: rf } = await import("node:fs/promises");
  const { createWriteStream, readdirSync } = await import("node:fs");
  const muxjs = (await import("mux.js")).default ?? (await import("mux.js"));
  const files = readdirSync(segmentsDir).filter((f) => /\.ts$/.test(f)).sort();
  const transmuxer = new muxjs.mp4.Transmuxer({ keepOriginalTimestamps: false });
  const out = createWriteStream(outFile);
  let wrote = 0;
  let initWritten = false;
  const pending = [];
  transmuxer.on("data", (segment) => {
    if (segment.initSegment && !initWritten) {
      initWritten = true;
      out.write(Buffer.from(segment.initSegment));
      wrote += segment.initSegment.byteLength;
    }
    // Backpressure: pause pushing if the kernel buffer is full.
    const buf = Buffer.from(segment.data);
    wrote += buf.length;
    if (!out.write(buf)) pending.push(new Promise((r) => out.once("drain", r)));
  });
  for (const f of files) {
    if (pending.length) {
      await Promise.all(pending.splice(0));
    }
    const buf = await rf(path.join(segmentsDir, f));
    transmuxer.push(new Uint8Array(buf));
    transmuxer.flush();
  }
  await new Promise((r) => out.end(r));
  if (!initWritten) throw new Error("mux.js produced no init segment");
  log(`mux.js wrote ${(wrote / 1048576).toFixed(1)} MiB`);
}

function run(cmd, args, { cwd } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { cwd, stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    p.stderr.on("data", (d) => (err += d));
    p.on("error", reject);
    p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exited ${code}: ${err.slice(-2000)}`))));
  });
}

// --------------------------------------------------------------------------
// misc
// --------------------------------------------------------------------------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseArgs(args) {
  const out = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a.startsWith("--")) continue;
    const key = a.slice(2);
    const next = args[i + 1];
    if (next && !next.startsWith("--")) {
      out[key] = next;
      i++;
    } else out[key] = true;
  }
  return out;
}
