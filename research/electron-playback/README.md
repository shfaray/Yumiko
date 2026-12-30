# research/electron-playback

Исследовательский прототип к тикету #5: как играть HLS **поток** чужого
**хостинг-плеера** в Electron, не отключая `webSecurity`.

Это не код приложения. Здесь только то, что нужно, чтобы измерить и сравнить
транспорты на живом эпизоде. Отчёт: `docs/research/electron-playback.md`.

```
core/resolve.js        резолв Kodik и CVH (только main process)
main/main.js           окно, CLI, IPC, режимы транспорта, bench-драйвер
main/proxy.js          локальный HTTP-прокси 127.0.0.1 + Range + кеш сегментов
main/protocol.js       custom protocol yumi-stream:// + Range
renderer/player.js     hls.js, переключение качества, субтитры, замеры seek
bench/headers.mjs      CORS/заголовки/Range на реальных CDN -> bench/headers.json
bench/range-probe.mjs  что делают CDN с Range и что делает наш прокси
bench/qualities.mjs    заявленное качество Kodik против реального (ffprobe)
bench/run-all.sh       матрица транспортов -> bench/runs/*.json
```

## Запуск

```bash
cd research/electron-playback
npm install                       # electron 45 + hls.js 1.6

# играть Kodik через локальный прокси
npx electron . --player=kodik --anime=21747 --episode=1 --transport=proxy

# играть CVH (OK.ru CDN)
npx electron . --player=cvh --anime=21747 --episode=1 --transport=proxy
```

## CLI

| Флаг | Смысл |
|---|---|
| `--player=kodik\|cvh` | какой **хостинг-плеер** резолвить |
| `--anime=<id>` `--episode=<n>` | тайтл и эпизод в источнике |
| `--transport=direct\|webrequest\|webrequest-cors\|proxy\|protocol` | механизм доставки потока в рендерер |
| `--bench` | скрытое окно, проиграть эпизод, перемотать, напечатать `BENCH_RESULT <json>` и выйти |
| `--break-url` | испортить подпись первого резолва: проверка пути «403 → перерезолв» |
| `--subs-demo` | подложить синтетический WebVTT: проверка `<track>` в Electron |
| `--insecure` | запустить с `webSecurity: false` — **только** чтобы доказать, что так делать не надо |

## Транспорты

| `--transport` | Что делает main | Что видит рендерер |
|---|---|---|
| `direct` | ничего | настоящий подписанный URL CDN |
| `webrequest` | подменяет `User-Agent`/`Referer` в `onBeforeSendHeaders` | настоящий URL |
| `webrequest-cors` | то же + удаляет `Origin` + вписывает `Access-Control-Allow-Origin` в `onHeadersReceived` | настоящий URL |
| `proxy` | локальный HTTP-прокси на 127.0.0.1, переписывает плейлисты, кеширует сегменты | `http://127.0.0.1:<port>/…` |
| `protocol` | `yumi-stream://` через `protocol.handle` | `yumi-stream://<id>/…` |

`webSecurity` включён во всех режимах, кроме `--insecure`.
Для Kodik синтетический master собирается в main: у Kodik нет master-плейлиста,
а рендереру нужен один непрозрачный URL и работающие `hls.levels`.

## Замеры

```bash
node bench/headers.mjs                    # матрица CORS/заголовков/Range
node bench/range-probe.mjs                # Range у CDN и у прокси
node bench/qualities.mjs --anime=610      # ключ качества против реального разрешения
bash bench/run-all.sh                     # все транспорты -> bench/runs/*.json
```

`bench/runs/*.log` в git не попадают, `*.json` — попадают: это сырые результаты
прогонов, на которые ссылается отчёт.

## Дисплей

`--bench` открывает окно скрытым (`show: false`), но Chromium всё равно требует
рабочий X/Wayland. Здесь прогоны шли на реальном Wayland-дисплее
(`--ozone-platform=wayland`, Electron 45.8.3 / Chromium 156). На headless-машине
нужен `xvfb-run`.
