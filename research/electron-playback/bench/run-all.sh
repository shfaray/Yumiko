#!/usr/bin/env bash
# Runs the bench matrix and stores one JSON + one log per transport.
# Usage: bash bench/run-all.sh [anime] [episode]
set -uo pipefail
cd "$(dirname "$0")/.."
ANIME="${1:-21747}"
EP="${2:-1}"
OUT=bench/runs
mkdir -p "$OUT"

ELECTRON=./node_modules/.bin/electron
COMMON="--no-sandbox . --anime=$ANIME --episode=$EP --bench"

run() {
  local name="$1"; shift
  echo "▶ $name"
  timeout 180 $ELECTRON $COMMON "$@" > "$OUT/$name.log" 2>&1
  local code=$?
  node -e '
    const fs = require("fs");
    const file = process.argv[1];
    const raw = fs.readFileSync(file, "utf8");
    const i = raw.indexOf("BENCH_RESULT ");
    if (i < 0) { console.error("  no BENCH_RESULT (exit " + process.argv[2] + ")"); process.exit(0); }
    const data = JSON.parse(raw.slice(i + 13));
    const r = data.result || {};
    fs.writeFileSync(file.replace(/\.log$/, ".json"), JSON.stringify(data, null, 2));
    const summary = {
      transport: r.transport,
      probe: r.probe,
      firstFrameMs: r.firstFrameMs,
      levels: (r.levels || []).map((l) => l.name || l.height),
      seeks: r.seeks,
      errors: (r.errors || []).map((e) => `${e.typeName}/${e.details || e.type}${e.fatal ? " fatal" : ""}: ${e.reason}`),
      subtitles: r.subtitles,
      segments: r.segmentsObserved,
      currentLevel: r.currentLevel,
      bufferedFinal: r.bufferedFinal,
      transportStats: data.transportStats,
    };
    console.log("  firstFrame=" + summary.firstFrameMs + "ms levels=" + summary.levels.join("/") +
      " seeks=" + (summary.seeks || []).map((s) => s.seekEventMs).join(",") + "ms");
  ' "$OUT/$name.log" "$code"
}

run kodik-proxy --player=kodik --transport=proxy
run kodik-protocol --player=kodik --transport=protocol
run kodik-direct --player=kodik --transport=direct
run cvh-proxy --player=cvh --transport=proxy
run cvh-protocol --player=cvh --transport=protocol
run cvh-direct --player=cvh --transport=direct
run cvh-webrequest --player=cvh --transport=webrequest
run cvh-webrequest-cors --player=cvh --transport=webrequest-cors
run kodik-proxy-broken --player=kodik --transport=proxy --break-url
run kodik-proxy-subs --player=kodik --transport=proxy --subs-demo
