#!/usr/bin/env node
// Integrity check for a finished download, pure JS (no ffprobe required).
// Reads ISO BMFF atoms, reports container type, duration, tracks, faststart layout,
// sha256 and detects truncation. Optionally cross-checks with ffprobe if installed.
//
//   node verify-mp4.mjs <file> [--expect-seconds 1578.2] [--tolerance 15]

import { createHash } from "node:crypto";
import { createReadStream, existsSync, statSync } from "node:fs";
import { open } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const args = process.argv.slice(2);
const file = args[0];
const opt = (k, d) => {
  const i = args.indexOf("--" + k);
  return i >= 0 ? Number(args[i + 1]) : d;
};
if (!file || !existsSync(file)) {
  console.error("usage: node verify-mp4.mjs <file> [--expect-seconds N] [--tolerance S]");
  process.exit(2);
}
const expect = opt("expect-seconds", null);
const tolerance = opt("tolerance", 15);
const size = statSync(file).size;

// --- top-level atom walk (streaming, so multi-GB files are fine) ---
const fh = await open(file, "r");
const atoms = [];
let offset = 0;
while (offset < size) {
  const head = Buffer.alloc(16);
  const { bytesRead } = await fh.read(head, 0, 16, offset);
  if (bytesRead < 8) break;
  let boxSize = head.readUInt32BE(0);
  const type = head.toString("latin1", 4, 8);
  let header = 8;
  if (boxSize === 1) {
    boxSize = Number(head.readBigUInt64BE(8));
    header = 16;
  } else if (boxSize === 0) boxSize = size - offset;
  if (boxSize < 8 || offset + boxSize > size) {
    atoms.push({ type, size: boxSize, offset, truncated: true });
    break;
  }
  atoms.push({ type, size: boxSize, offset });
  offset += boxSize;
}
await fh.close();

const types = atoms.map((a) => a.type);
const isFmp4 = types.includes("moof");

// --- read moov (and the first moof for fMP4 timing) into memory ---
const moov = atoms.find((a) => a.type === "moov");
const moofs = atoms.filter((a) => a.type === "moof");
let durationSec = null;
let tracks = [];
let faststart = null;

if (moov) {
  const payload = await readAt(file, moov.offset + 8, moov.size - 8);
  const mvhd = findBox(payload, ["mvhd"]);
  let movieDuration = null;
  if (mvhd) {
    const version = mvhd.data.readUInt8(0);
    const timescale = version === 1 ? Number(mvhd.data.readBigUInt64BE(20)) : mvhd.data.readUInt32BE(12);
    const dur = version === 1 ? Number(mvhd.data.readBigUInt64BE(28)) : mvhd.data.readUInt32BE(16);
    movieDuration = timescale ? dur / timescale : null;
  }
  // tracks
  for (const t of findBoxesTop(payload, "trak")) {
    const trakBuf = payload.subarray(t.start, t.end);
    const tkhd = findBox(trakBuf, ["tkhd"]);
    const mdhd = findBox(trakBuf, ["mdia", "mdhd"]);
    const hdlr = findBox(trakBuf, ["mdia", "hdlr"]);
    const stsd = findBox(trakBuf, ["mdia", "minf", "stbl", "stsd"]);
    let width = null, height = null, trackId = null;
    if (tkhd) {
      const v = tkhd.data.readUInt8(0);
      trackId = v === 1 ? tkhd.data.readUInt32BE(20) : tkhd.data.readUInt32BE(12);
      width = tkhd.data.readUInt32BE(tkhd.data.length - 8) / 65536;
      height = tkhd.data.readUInt32BE(tkhd.data.length - 4) / 65536;
    }
    let handler = null;
    if (hdlr) handler = hdlr.data.toString("latin1", 8, 12);
    let codec = null;
    if (stsd && stsd.data.length > 16) codec = stsd.data.toString("latin1", 12, 16);
    let trackDuration = null;
    let timescale = null;
    if (mdhd) {
      const v = mdhd.data.readUInt8(0);
      timescale = v === 1 ? Number(mdhd.data.readBigUInt64BE(20)) : mdhd.data.readUInt32BE(12);
      const dur = v === 1 ? Number(mdhd.data.readBigUInt64BE(32)) : mdhd.data.readUInt32BE(16);
      trackDuration = timescale && dur < 0xffffffff ? dur / timescale : null;
    }
    tracks.push({ id: trackId, handler, codec, width, height, duration: trackDuration, timescale });
  }
  faststart = atoms.findIndex((a) => a.type === "moov") < atoms.findIndex((a) => a.type === "mdat");
  durationSec = movieDuration != null && movieDuration < 1e6 ? movieDuration : tracks.map((t) => t.duration).filter(Boolean).sort((a, b) => b - a)[0] ?? null;

  // Fragmented MP4 (mux.js, HLS fMP4 concat) has no overall duration: mvhd/mdhd
  // carry 0xffffffff. Sum fragment durations from moof/traf/trun + tfdt.
  if (isFmp4 && moofs.length) {
    const trex = new Map(); // trackId -> defaultSampleDuration
    for (const b of findBoxes(payload, ["mvex", "trex"])) {
      const id = b.data.readUInt32BE(4);
      trex.set(id, b.data.readUInt32BE(12));
    }
    const tsById = new Map(tracks.map((t) => [t.id, t.timescale]));
    const ends = new Map();
    for (const m of moofs) {
      const mbuf = await readAt(file, m.offset, m.size);
      // mbuf includes the moof header; children start at 8.
      for (const traf of findBoxesTop(mbuf, "traf", 8)) {
        const tbuf = mbuf.subarray(traf.start, traf.end);
        const tfhd = findBox(tbuf, ["tfhd"]);
        if (!tfhd) continue;
        const trackId = tfhd.data.readUInt32BE(4);
        const tfhdFlags = tfhd.data.readUInt32BE(0) & 0xffffff;
        let defaultSampleDuration = trex.get(trackId) ?? 0;
        if (tfhdFlags & 0x08) {
          // default_sample_duration present
          let p = 8;
          if (tfhdFlags & 0x01) p += 8; // base_data_offset
          if (tfhdFlags & 0x02) p += 4; // sample_description_index
          defaultSampleDuration = tfhd.data.readUInt32BE(p);
        }
        const tfdt = findBox(tbuf, ["tfdt"]);
        let base = ends.get(trackId) ?? 0;
        if (tfdt) {
          const v = tfdt.data.readUInt8(0);
          base = v === 1 ? Number(tfdt.data.readBigUInt64BE(4)) : tfdt.data.readUInt32BE(4);
        }
        for (const tr of findBoxes(tbuf, ["trun"])) {
          const flags = tr.data.readUInt32BE(0) & 0xffffff;
          const count = tr.data.readUInt32BE(4);
          const hasDuration = flags & 0x100;
          const hasSize = flags & 0x200;
          const hasFlags = flags & 0x400;
          const hasCto = flags & 0x800;
          let p = 8;
          if (flags & 0x01) p += 4; // data_offset
          if (flags & 0x04) p += 4; // first_sample_flags
          let dur = 0;
          for (let i = 0; i < count; i++) {
            dur += hasDuration ? tr.data.readUInt32BE(p) : defaultSampleDuration;
            p += (hasDuration ? 4 : 0) + (hasSize ? 4 : 0) + (hasFlags ? 4 : 0) + (hasCto ? 4 : 0);
          }
          base += dur;
        }
        ends.set(trackId, base);
      }
    }
    let best = 0;
    for (const [id, end] of ends) {
      const ts = tsById.get(id);
      if (ts && end / ts > best) best = end / ts;
    }
    if (best > 0) durationSec = best;
  }
}

// sha256 + read-head check
const sha256 = await new Promise((resolve, reject) => {
  const h = createHash("sha256");
  createReadStream(file).on("data", (d) => h.update(d)).on("end", () => resolve(h.digest("hex"))).on("error", reject);
});

const ffprobe = await probeWithFfprobe(file);

const result = {
  file,
  sizeBytes: size,
  atoms: atoms.slice(0, 6).map((a) => `${a.type}:${a.size}`),
  fragmented: isFmp4,
  faststart,
  container: types[0],
  durationSec: durationSec != null ? +durationSec.toFixed(3) : null,
  tracks,
  sha256,
  truncated: atoms.some((a) => a.truncated),
  expectSeconds: expect,
  durationDelta: expect != null && durationSec != null ? +(durationSec - expect).toFixed(2) : null,
  ffprobe,
  ok: true,
};
result.ok =
  !result.truncated &&
  types[0] === "ftyp" &&
  (types.includes("moov") || isFmp4) &&
  types.includes("mdat") &&
  (expect == null || (durationSec != null && Math.abs(durationSec - expect) <= tolerance));
if (ffprobe?.streams?.length) result.ok = result.ok && ffprobe.streams.length >= 1;
console.log(JSON.stringify(result, null, 1));
process.exit(result.ok ? 0 : 1);

// ---------------- helpers ----------------

async function readAt(f, off, len) {
  const fh = await open(f, "r");
  const buf = Buffer.alloc(len);
  await fh.read(buf, 0, len, off);
  await fh.close();
  return buf;
}

// Walk the box tree along a path, returning {data, start, end} of the payload.
function findBox(buf, pathArr, start = 0, end = buf.length) {
  let off = start;
  while (off + 8 <= end) {
    const size = buf.readUInt32BE(off);
    const type = buf.toString("latin1", off + 4, off + 8);
    if (size < 8) return null;
    if (type === pathArr[0]) {
      if (pathArr.length === 1) return { data: buf.subarray(off + 8, off + size), start: off + 8, end: off + size };
      return findBox(buf, pathArr.slice(1), off + 8, off + size);
    }
    off += size;
  }
  return null;
}

function findBoxesTop(buf, type, start = 0, end = buf.length) {
  const out = [];
  let off = start;
  while (off + 8 <= end) {
    const size = buf.readUInt32BE(off);
    if (size < 8) break;
    if (buf.toString("latin1", off + 4, off + 8) === type) out.push({ start: off + 8, end: off + size });
    off += size;
  }
  return out;
}

function findBoxes(buf, pathArr, start = 0, end = buf.length) {
  let off = start;
  while (off + 8 <= end) {
    const size = buf.readUInt32BE(off);
    const type = buf.toString("latin1", off + 4, off + 8);
    if (size < 8) return [];
    if (type === pathArr[0]) {
      if (pathArr.length === 1) return [{ data: buf.subarray(off + 8, off + size) }];
      return findBoxes(buf, pathArr.slice(1), off + 8, off + size);
    }
    off += size;
  }
  return [];
}

async function probeWithFfprobe(f) {
  if (!process.env.KEEP_FFPROBE && !existsSync("/usr/bin/ffprobe") && !existsSync("/usr/local/bin/ffprobe")) return null;
  const exec = promisify(execFile);
  try {
    const { stdout } = await exec("ffprobe", [
      "-v", "error", "-show_entries", "format=duration,format_name:stream=codec_name,codec_type,width,height",
      "-of", "json", f,
    ]);
    const j = JSON.parse(stdout);
    return { duration: Number(j.format?.duration), format: j.format?.format_name, streams: j.streams ?? [] };
  } catch {
    return null;
  }
}
