# Прототип офлайн-загрузки HLS (ресёрч-тикет #4)

Не часть приложения: живёт только на ветке `research/offline-downloads`.
Отчёт с выводами — [`docs/research/offline-downloads.md`](../../docs/research/offline-downloads.md).

## Что здесь

| файл | назначение |
| --- | --- |
| `hls-download.mjs` | загрузчик HLS без зависимостей: master/media playlist, выбор качества, `EXT-X-BYTERANGE`, `EXT-X-KEY` (AES-128), `EXT-X-MAP`, конкурентность, ретраи, resume, JSON-lines прогресс, сборка в mp4 (`ffmpeg`, `mux.js` или чистая склейка fMP4) |
| `verify-mp4.mjs` | проверка целостности готового файла на чистом JS: атомы ISO BMFF, длительность, дорожки, `faststart`, усечение, sha256; сверка с ffprobe, если он есть |
| `probe-playback.mjs` | воспроизведение скачанного файла в Chromium (тот же медиастек, что у Electron): загрузка, play, seek 50 %/90 %, ошибки |
| `ffwasm-bench.mjs` | замер `@ffmpeg/core` (ffmpeg.wasm) в Chromium против нативного ffmpeg на одном и том же TS |

`mux.js` и `playwright-core` — devDependencies прототипа (не приложения).

## Установка

```bash
cd research/offline-downloads
npm install
```

Нужен Node >= 20 (проверено на v26.15.1) и системный `ffmpeg`/`ffprobe` для `--mux ffmpeg`
(проверено на ffmpeg 9.0.3). Chromium для `probe-playback.mjs` берётся из кеша Playwright
(`~/.cache/ms-playwright/chromium-*/chrome-linux64/chrome`) или из `CHROMIUM_PATH`.

## Скачать эпизод

```bash
# media playlist напрямую (так отдаёт AniLibria: отдельный URL на качество)
node hls-download.mjs \
  --url 'https://cache.libria.fun/videos/media/ts/10349/1/720/....m3u8?countryIso=US' \
  --out /tmp/yumiko-720 --height 720 --concurrency 4 --mux muxjs

# master playlist с выбором варианта по высоте
node hls-download.mjs --url 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8' \
  --height 432 --out /tmp/apple --mux concat
```

Ключи: `--height` (точная высота, иначе ближайшая снизу), `--max-height`, `--concurrency`,
`--retries`, `--mux ffmpeg|muxjs|concat|none`, `--keep-segments`, `--user-agent`, `--referer`,
`--quiet`. Прогресс идёт в stdout строками JSON, логи — в stderr.

`Ctrl-C` прерывает загрузку, состояние сохраняется в `<out>/state.json`; повторный запуск
с тем же `--out` продолжает с места обрыва.

## Проверить и проиграть

```bash
node verify-mp4.mjs /tmp/yumiko-720/episode.mp4 --expect-seconds 1578.2
node probe-playback.mjs /tmp/yumiko-720/episode.mp4 --scheme file
node probe-playback.mjs /tmp/yumiko-720/episode.mp4 --scheme http   # эмуляция custom protocol с Range
```

## Замер ffmpeg.wasm

```bash
mkdir -p /tmp/ffwasm && cd /tmp/ffwasm && npm init -y && npm i @ffmpeg/ffmpeg@0.13.0 @ffmpeg/core@0.13.0
cd -  # обратно в research/offline-downloads
node ffwasm-bench.mjs --input <file.ts> --ffwasm-dir /tmp/ffwasm/node_modules
```

## Результаты прогонов (30.12.2026)

Источник: AniLibria, релиз 10349, эпизод 1, длительность 1578.2 с.

| качество | сегментов | скачано сегментов | `episode.mp4` | битрейт |
| --- | --- | --- | --- | --- |
| 480p | 158 | 192.9 МБ | 182.8 МБ | 0.98 Мбит/с |
| 720p | 158 | 453.8 МБ | 438.4 МБ | 2.30 Мбит/с |
| 1080p | 158 | 844.0 МБ | — (не качался целиком) | 4.28 Мбит/с |

- 720p: 158 сегментов за 85 с при `--concurrency 4` (~5.3 МБ/с), mux.js — 6.2 с, пик RSS 255 МБ.
- 480p: прерывание на 16/158 и докачка — ок, 42.7 с на остаток.
- ffmpeg `-c copy` (158 файлов через concat-демуксер) — 5.5 с; mux.js — 6.2 с; ffmpeg.wasm — 6.2 с exec и 11.4 с стены на 453.8 МБ, нативный ffmpeg на одном файле — 2.65 с.
- Воспроизведение в Chromium: все три mp4 (ffmpeg TS→mp4, mux.js TS→fMP4, склейка fMP4) играют, seek на 50 %/90 % — 30–215 мс. Конкатенация сырых `.ts` — `MEDIA_ERR_SRC_NOT_SUPPORTED` (код 4).
