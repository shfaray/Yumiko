#!/usr/bin/env node
// Benchmarks @ffmpeg/core (ffmpeg.wasm) inside Chromium against native ffmpeg,
// remuxing the same MPEG-TS input with `-c copy`.
//
// Setup (once):
//   cd research/offline-downloads && npm i
//   cd /tmp/ffwasm && npm init -y && npm i @ffmpeg/ffmpeg@0.13.0 @ffmpeg/core@0.13.0
//
// Run:
//   node ffwasm-bench.mjs --input <file.ts> --ffwasm-dir /tmp/ffwasm/node_modules
//
// Prints JSON: { inputBytes, wasmMs, wasmMBps, nativeMs, nativeMBps, outBytes, coreAssets }

import { createServer } from "node:http";
import { createReadStream, existsSync, readdirSync, statSync } from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const get = (k) => {
  const i = args.indexOf("--" + k);
  return i >= 0 ? args[i + 1] : null;
};
const input = path.resolve(get("input") ?? "");
const ffwasmDir = get("ffwasm-dir") ?? "/tmp/ffwasm/node_modules";
if (!input || !existsSync(input)) {
  console.error("usage: node ffwasm-bench.mjs --input <file.ts> --ffwasm-dir <node_modules>");
  process.exit(2);
}
const pkg = (n) => path.join(ffwasmDir, n);
const coreEsm = path.join(pkg("@ffmpeg/core"), "dist/esm");
const coreWasmSize = statSync(path.join(coreEsm, "ffmpeg-core.wasm")).size;
const coreJsSize = statSync(path.join(coreEsm, "ffmpeg-core.js")).size;

const INDEX_HTML = `<!doctype html><meta charset="utf-8"><title>ffmpeg.wasm bench</title><body>bench</body>`;

const MIME = {
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".wasm": "application/wasm",
  ".html": "text/html; charset=utf-8",
  ".ts": "video/mp2t",
  ".mp4": "video/mp4",
};

const roots = [
  ["/vendor/", pkg("@ffmpeg/ffmpeg")],
  ["/core/", coreEsm],
];

const server = createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/") {
    res.writeHead(200, { "content-type": MIME[".html"] }).end(INDEX_HTML);
    return;
  }
  if (url.pathname === "/media/in.ts") {
    res.writeHead(200, { "content-type": MIME[".ts"], "content-length": statSync(input).size });
    createReadStream(input).pipe(res);
    return;
  }
  for (const [prefix, dir] of roots) {
    if (url.pathname.startsWith(prefix)) {
      const file = path.join(dir, decodeURIComponent(url.pathname.slice(prefix.length)));
      if (existsSync(file) && statSync(file).isFile()) {
        res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream" });
        createReadStream(file).pipe(res);
        return;
      }
    }
  }
  res.writeHead(404).end("not found");
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/`;

const { chromium } = await import("playwright-core");
const browser = await chromium.launch({ executablePath: findChromium(), headless: true });
const page = await browser.newPage();
await page.goto(base);
page.on("console", (m) => console.error("[page]", m.text()));

const t0 = Date.now();
const result = await page.evaluate(async () => {
  const { FFmpeg } = await import("/vendor/dist/esm/index.js");
  const ff = new FFmpeg();
  const logs = [];
  ff.on("log", ({ message }) => logs.push(message));
  const loadStart = performance.now();
  await ff.load({ coreURL: "/core/ffmpeg-core.js", wasmURL: "/core/ffmpeg-core.wasm" });
  const loadMs = performance.now() - loadStart;
  const input = new Uint8Array(await (await fetch("/media/in.ts")).arrayBuffer());
  await ff.writeFile("in.ts", input);
  const t = performance.now();
  const code = await ff.exec(["-hide_banner", "-i", "in.ts", "-c", "copy", "-movflags", "+faststart", "out.mp4"]);
  const execMs = performance.now() - t;
  const out = await ff.readFile("out.mp4");
  let magic = "";
  for (let i = 0; i < 12; i++) magic += String.fromCharCode(out[i]);
  return { loadMs, execMs, code, inBytes: input.length, outBytes: out.length, magic, logs: logs.slice(-8) };
});
const wallMs = Date.now() - t0;

const nativeStart = Date.now();
const outNative = path.join(await mkdtemp(path.join(tmpdir(), "yumiko-native-")), "out.mp4");
execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-i", input, "-c", "copy", "-movflags", "+faststart", "-y", outNative]);
const nativeMs = Date.now() - nativeStart;

console.log(
  JSON.stringify(
    {
      input: path.basename(input),
      inputBytes: statSync(input).size,
      coreWasmBytes: coreWasmSize,
      coreJsBytes: coreJsSize,
      wasmLoadMs: Math.round(result.loadMs),
      wasmExecMs: Math.round(result.execMs),
      wasmWallMs: wallMs,
      wasmMBps: +(statSync(input).size / 1e6 / (result.execMs / 1000)).toFixed(1),
      nativeMs,
      nativeMBps: +(statSync(input).size / 1e6 / (nativeMs / 1000)).toFixed(1),
      wasmOutBytes: result.outBytes,
      nativeOutBytes: statSync(outNative).size,
      wasmMagic: result.magic,
      wasmLogs: result.logs,
    },
    null,
    1,
  ),
);
await browser.close();
server.close();

function findChromium() {
  const glob = path.join(process.env.HOME, ".cache/ms-playwright");
  const dirs = readdirSync(glob).filter((d) => d.startsWith("chromium-")).sort().reverse();
  for (const d of dirs) {
    const p = path.join(glob, d, "chrome-linux64", "chrome");
    if (existsSync(p)) return p;
  }
  throw new Error("no chromium in playwright cache");
}

