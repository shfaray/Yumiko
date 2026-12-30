#!/usr/bin/env node
// Playback probe: does Chromium (same media stack as Electron's <video>) play and
// seek a downloaded episode? Uses the Chromium already in the Playwright cache.
//
//   node probe-playback.mjs <file> [<file> ...] [--scheme file|http]
//
// Prints one JSON line per file with metadata, play/seek results and media errors.

import { createServer } from "node:http";
import { createReadStream, statSync, existsSync, readdirSync } from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const args = process.argv.slice(2);
const schemeFlag = args.indexOf("--scheme");
const scheme = schemeFlag >= 0 ? args.splice(schemeFlag, 2)[1] : "file";
const files = args.filter((a) => !a.startsWith("--"));

const { chromium } = await import("playwright-core");

const exe = process.env.CHROMIUM_PATH ?? findChromium();
if (!exe) {
  console.error("no chromium found; set CHROMIUM_PATH");
  process.exit(2);
}

let server = null;
let base = null;
if (scheme === "http") {
  server = createServer((req, res) => {
    const name = decodeURIComponent(new URL(req.url, "http://x").pathname.slice(1));
    const file = files.find((f) => path.basename(f) === name);
    if (!file) return res.writeHead(404).end();
    const size = statSync(file).size;
    const range = req.headers.range;
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      const start = Number(m[1] || 0);
      const end = m[2] ? Number(m[2]) : size - 1;
      res.writeHead(206, {
        "content-type": "video/mp4",
        "content-range": `bytes ${start}-${end}/${size}`,
        "accept-ranges": "bytes",
        "content-length": end - start + 1,
      });
      createReadStream(file, { start, end }).pipe(res);
    } else {
      res.writeHead(200, {
        "content-type": "video/mp4",
        "content-length": size,
        "accept-ranges": "bytes",
      });
      createReadStream(file).pipe(res);
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}/`;
}

const dir = await mkdtemp(path.join(tmpdir(), "yumiko-probe-"));
const pageFile = path.join(dir, "index.html");
await writeFile(
  pageFile,
  `<!doctype html><meta charset="utf-8"><video id="v" preload="auto"></video><script>
   window.__probe = () => { const v = document.getElementById('v'); return {
     currentTime: v.currentTime, duration: v.duration, paused: v.paused,
     readyState: v.readyState, networkState: v.networkState,
     videoWidth: v.videoWidth, videoHeight: v.videoHeight,
     error: v.error && { code: v.error.code, message: v.error.message },
     seekable: Array.from({length: v.seekable.length}, (_, i) => [v.seekable.start(i), v.seekable.end(i)]),
     buffered: Array.from({length: v.buffered.length}, (_, i) => [v.buffered.start(i), v.buffered.end(i)]),
   }; };
   window.__wait = (ev, ms) => new Promise((resolve) => {
     const v = document.getElementById('v');
     const t = setTimeout(() => resolve({ ok: false, timeout: ev }), ms);
     v.addEventListener(ev, () => { clearTimeout(t); resolve({ ok: true, ev }); }, { once: true });
   });
   </script>`,
);

const browser = await chromium.launch({
  executablePath: exe,
  headless: true,
  args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"],
});

for (const file of files) {
  const src = scheme === "http" ? base + encodeURIComponent(path.basename(file)) : "file://" + path.resolve(file);
  const page = await browser.newPage();
  const consoleErrors = [];
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
  await page.goto("file://" + pageFile);

  const result = await page.evaluate(async (src) => {
    const v = document.getElementById("v");
    const report = { src };
    const t0 = performance.now();
    v.src = src;
    await new Promise((resolve) => {
      const done = () => resolve();
      v.addEventListener("loadedmetadata", done, { once: true });
      v.addEventListener("error", done, { once: true });
      setTimeout(done, 15000);
    });
    report.loadMs = Math.round(performance.now() - t0);
    report.metadata = window.__probe();
    if (report.metadata.error) return report;

    v.currentTime = 60;
    await window.__wait("seeked", 10000);
    v.play().catch((e) => (report.playError = String(e)));
    const r = await Promise.race([
      window.__wait("timeupdate", 8000),
      new Promise((res) => setTimeout(() => res({ ok: false, timeout: "timeupdate" }), 8000)),
    ]);
    await new Promise((res) => setTimeout(res, 1200));
    report.afterPlay = { ...window.__probe(), timeupdate: r };

    // seek to 50% and 90%
    for (const frac of [0.5, 0.9]) {
      const target = Math.floor(report.metadata.duration * frac);
      const before = v.currentTime;
      const s0 = performance.now();
      v.currentTime = target;
      const seeked = await window.__wait("seeked", 15000);
      report[`seek_${frac}`] = {
        target,
        before: +before.toFixed(2),
        tookMs: Math.round(performance.now() - s0),
        seeked: seeked.ok,
        currentTime: +v.currentTime.toFixed(2),
        readyState: v.readyState,
        // frame actually decoded after the seek
        painted: await new Promise((resolve) => {
          const done = () => resolve(true);
          v.requestVideoFrameCallback ? v.requestVideoFrameCallback(done) : setTimeout(done, 500);
          setTimeout(() => resolve(false), 5000);
        }),
      };
    }
    v.pause();
    report.final = window.__probe();
    return report;
  }, src);

  console.log(JSON.stringify({ file: path.basename(file), scheme, ...result, consoleErrors: consoleErrors.slice(0, 3) }));
  await page.close();
}

await browser.close();
server?.close();

function findChromium() {
  const home = process.env.HOME;
  const glob = `${home}/.cache/ms-playwright`;
  try {
    const dirs = readdirSync(glob).filter((d) => d.startsWith("chromium-")).sort().reverse();
    for (const d of dirs) {
      const p = path.join(glob, d, "chrome-linux64", "chrome");
      if (existsSync(p)) return p;
    }
  } catch {}
  return null;
}
