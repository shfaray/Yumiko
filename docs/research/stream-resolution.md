# Резолв HLS-потока из хостинг-плееров YummyAnime

Статус: проверено живыми запросами 30.12.2026, ветка `research/stream-resolution`.
Тикет: #2 «Резолв HLS-потока из хостинг-плееров YummyAnime».

Область: путь от `iframe_url` из `GET /anime/{id}/videos` до воспроизводимого
**потока**. API-часть (каталог, эпизоды, поля `iframe_url`, `player_id`) уже
разобрана в `docs/research/yani-api.md` и здесь не дублируется.

Методика: `curl` + Chromium (Playwright) с записью сетевого журнала. Проверка
потока — `ffprobe`. Все запросы анонимные, без аккаунта и без cookies (кроме
сессионных `borth` у Alloha, см. §5). IP проверки — российский
(`80.234.78.203`). Тестовые тайтлы:

| id | Тайтл | Хостинг-плееры в `/videos` |
|---|---|---|
| 610 | Код Гиас: Восставший Лелуш 2 | Alloha, CVH, Kodik, Yummy |
| 21747 | (франшиза, 13 эпизодов) | Alloha, CVH, Kodik, Yummy |
| 10818 | Аватар: Легенда об Аанге | Aksor, Alloha |
| 1486 | Унесённые призраками | Aksor, Alloha, CVH, Kodik |

Дополнительно точечно: 481, 662 (Aksor).

---

## 1. Сводка

| `player_id` | Хостинг-плеер | Протокол | Промежуточный API | Обязательные заголовки | Макс. качество в тестах | Аудио | Нужен ли браузер/JS | `ffprobe` |
|---|---|---|---|---|---|---|---|---|
| 4 | Kodik | **HLS** (media playlist на качество) | `POST https://kodikplayer.com/ftor` | нет (Referer желателен, но не обязателен) | 720p | одно, AAC 2.0, вшито | **нет** | да |
| 3 | CVH (cdnvideohub → OK.ru) | **HLS** (master + media) | `GET plapi.cdnvideohub.com/api/v1/player/sv/...` | `Origin` (любой) на video; браузерный `User-Agent` на CDN | 1080p | одно, AAC 2.0, вшито | **нет** | да |
| 2 | Alloha | **HLS** (master из одного варианта на качество) | `POST https://alloha.yani.tv/bnsi/movies/{id}` | Referer на embed; `borth` на API; `Origin` на CDN | 1080p | до 9 дорожек, WebVTT-субтитры | **да** (borth генерирует JS) | да |
| 1 | Aksor | **MPEG-DASH** (MPD) | `GET https://player.aksor.tv/api/video/{hash}` | `Referer: https://player.aksor.tv/` на CDN | 1080p (единственное) | одно, AAC 2.0, вшито | **нет** | да |
| 12 | Yummy | **MPEG-DASH** (MPD) + собственное AES-шифрование | `GET https://yummyplayer.me/api/media/{id}/episodes/{n}` | `X-Player-Token` из HTML; Referer для получения токена | 1080p | до 20 треков (в тестах), ASS-субтитры | **да** (для расшифровки) | **нет** |

Главный вывод: **HLS без JS отдают только Kodik и CVH.** Alloha тоже HLS, но её
API защищён подписью `borth`, которую генерирует обфусцированный JS плеера.
Aksor и Yummy — DASH; Yummy вдобавок шифрует сегменты собственным AES-слоем и
`ffprobe` его не открывает.

---

## 2. Где заканчивается API и начинается хостинг-плеер

`GET /anime/{id}/videos` отдаёт `iframe_url` для каждой пары
(озвучка, хостинг-плеер, эпизод). Никаких m3u8/MPD в ответе API нет.
`iframe_url` — уже подписанная ссылка на embed-страницу; токены в ней
(`token_movie`, `token`) общие для тайтла и не пользовательские.

Соответствие `data.player_id` → хост embed (подтверждено на всех тестах):

| id | Название в API | Хост embed |
|---|---|---|
| 1 | Плеер Aksor | `player.aksor.tv/video/{hash}` |
| 2 | Плеер Alloha | `alloha.yani.tv/?token_movie=...&token=...` |
| 3 | Плеер CVH | `ru.yummyani.me/iframeCVH.html?dubbing_code=...&anime_id=...&episode=...` |
| 4 | Плеер Kodik | `kodikplayer.com/season/{season_id}/{hash}/720p?...` или `kodikplayer.com/video/{id}/{hash}/720p?...` |
| 12 | Плеер Yummy | `yummyplayer.me/player/{anime_id}/{episode}?...` |

Все пять embed-страниц открываются без аккаунта. Различается только набор
заголовков и необходимость исполнять JS.

---

## 3. Kodik (`player_id = 4`)

### 3.1 Последовательность

1. `GET` embed-страницы. Заголовки не обязательны:

   ```
   $ curl -sS 'https://kodikplayer.com/season/123403/f6d42297e811dc4d18a7c03caf3e9e2a/720p?translations=false&only_episode=true&only_season=true&episode=1'
   200, 20 061 Б
   ```

   `Referer` влияет только на содержимое подписи: с ним в HTML приходит
   `d=ru.yummyani.me`, `ref=https%3A%2F%2Fru.yummyani.me%2F`; без него —
   `d=kodikplayer.com`, `ref=""`. Работают оба варианта.

2. В HTML три переменные:

   ```js
   var type = "seria";           // или "video"
   var videoId = "1675474";      // id видео, не id из URL
   var urlParams = '{"d":"...","d_sign":"...:2701010219",
                     "pd":"kodikplayer.com","pd_sign":"...",
                     "ref":"https%3A%2F%2Fru.yummyani.me%2F","ref_sign":"...",
                     "translations":false,...}';
   ```

3. Найти hash. Для `/season/{id}/{hash}/` **hash из URL не подходит**: в HTML
   есть ссылка `seria/{videoId}/{hash}` — нужен именно этот hash. Для
   `/video/{id}/{hash}/` hash берётся из URL. Пример: у 21747 в URL
   `f6d42297...`, а рабочий hash — `741193cf5fc9b7268d19921046d8209b`.

4. `POST https://kodikplayer.com/ftor`, `application/x-www-form-urlencoded`:

   ```
   d=ru.yummyani.me&d_sign=...&pd=kodikplayer.com&pd_sign=...
   &ref=https://ru.yummyani.me/&ref_sign=...
   &type=seria&id=1675474&hash=741193cf5fc9b7268d19921046d8209b
   ```

   Тонкость: `ref` надо отправлять **раскодированным** (`https://...`), форма
   сама закодирует `:`. Если отправить уже закодированную строку, сервер вернёт
   `500` / `Error code: rs`. Cookies, Referer, Origin и User-Agent не нужны —
   проверено голым `curl`.

5. Ответ — JSON, где `links` — качества, а `src` зашифрован:

   ```json
   {"default":360,
    "links":{
      "240":[{"src":"iPZ0kPU6Tg9eUB...","type":"application/x-mpegURL"}],
      "360":[...],"480":[...],"720":[...]},
    "vast":[{"src":"https://exchange.buzzoola.com/ad/..."}]}
   ```

6. Расшифровка `src` (из `app.player_single.*.js`): к каждому символу-букве
   прибавить 18 по кругу (A–Z / a–z), затем `base64`-декодировать. Только если
   `src` не содержит `//`. Результат:

   ```
   https://p14.solodcdn.com/s/m/{base64 исходного пути}/{sha}:2026123019/720.mp4:hls:manifest.m3u8
   ```

7. `GET` полученного m3u8. Никаких заголовков не требуется, CORS открыт.
   Это **media playlist** на одно качество, не master.

### 3.2 Качества

Ключи `links` — «заявленные» качества, но фактическое разрешение может не
совпадать. На 610 ключ `720` отдал поток 854×480, на 21747 — 1280×720, на 1486 —
1280×694. Источник истины — `RESOLUTION` в плейлисте/`ffprobe`, а не ключ.

Наблюдённые наборы: `240/360/480/720` (610, 21747), `360/480/720` (1486).
1080p у Kodik ни в одном тесте не было.

### 3.3 Срок жизни и отказ

- В пути зашита подпись `:2026123019` (дата+час). Подмена любого символа
  подписи или хвоста → `403`. За 15 минут между запросами значение не
  изменилось; точный TTL не измерен (см. §13).
- Неверные `d_sign`/`ref_sign`/`hash` → `500`, HTML «Извините, но данной
  страницы не существует», `Error code: rs`.
- Неверный hash сезона вместо hash `seria` — та же ошибка `rs`.
- `links` может быть пустым/без нужного качества → переходить к следующему
  хостинг-плееру.

---

## 4. CVH (`player_id = 3`, cdnvideohub → OK.ru)

### 4.1 Последовательность

Embed-страница — обёртка над веб-компонентом
`https://player.cdnvideohub.com/s2/stable/video-player.umd.js`. В HTML
передаются `data-title-id` (= `anime_id`), `data-publisher-id=745`,
`data-aggregator=mali`, `priority-voice` (= `dubbing_code`).

1. `GET https://ru.yummyani.me/iframeCVH.html?dubbing_code=...&anime_id=...&episode=...`
   — 200, без заголовков.

2. Плейлист озвучек/эпизодов:

   ```
   GET https://plapi.cdnvideohub.com/api/v1/player/sv/playlist
       ?pub=745&aggr=mali&id={anime_id}&inct=true&ep={episode}
   200 application/json
   ```

   Заголовки не нужны. Ответ: `titleName`, `isSerial`, `items[]`, `vt`, `sc`,
   `ads`/`vast`. Элемент `items[]`:

   ```json
   {"cvhId":"019845c1-...","vkId":"9956747926256",
    "voiceStudio":"AniLibria","voiceType":"Многоголосый",
    "season":2,"episode":1}
   ```

   У фильма (`isSerial:false`) полей `season`/`episode` нет.

   **Выбор дорожки:** брать элемент, у которого `voiceStudio` совпадает с
   `dubbing_code` из `iframe_url` (для субтитров — `voiceType:"Субтитры"`).
   Если брать просто «первый элемент с нужным episode», получите чужую
   озвучку: на 21747 первым идёт «Студийная Банда», а в embed —
   `dubbing_code=AnimeVost`.

3. Видео:

   ```
   GET https://plapi.cdnvideohub.com/api/v1/player/sv/video/{vkId}?vt={vt}
   Origin: https://ru.yummyani.me      # обязателен, значение любое
   200 application/json
   ```

   Без `Origin` — `403 {"error":"forbidden"}`. `Origin: https://google.com`
   тоже работает. Referer не нужен.

   Ответ: `sources.hlsUrl`, `sources.dashUrl`, `sources.mpeg*Url`,
   `failoverHost`, `thumbUrl`, `status:"STATUS_OK"`.

4. `GET sources.hlsUrl` — CDN OK.ru. Нужен **браузерный User-Agent**:
   с `curl/8` — `400`, с Chrome UA — `200`. Referer/Origin не нужны.

### 4.2 Качества и аудио

`hlsUrl` — master playlist с шестью вариантами: 144, 240, 360, 480, 720, 1080.
У каждого варианта свой AAC 2.0; отдельных аудиодорожек нет — аудио определяется
выбранной озвучкой (`vkId`). Субтитры в ответе не отдаются; элемент
`voiceType:"Субтитры"` — отдельное видео.

### 4.3 Срок жизни и отказ

- `hlsUrl` содержит `expires=<epoch>` — ровно +24 ч от запроса, и `srcIp=<IP>`.
  Ссылка привязана к IP и подписи; на другом IP не проверялась.
- `status` может быть не `STATUS_OK`; `sources` может отсутствовать → следующий
  хостинг-плеер.
- 403 на `video` без `Origin`; 400/403 на CDN без UA.

---

## 5. Alloha (`player_id = 2`)

Это единственный HLS-плеер с полноценным multi-audio и WebVTT-субтитрами, но и
единственный, которому для резолва нужен браузер.

### 5.1 Последовательность

1. `GET` embed-страницы. **Обязателен любой `Referer`**:

   ```
   без Referer            → 404
   Referer: https://ru.yummyani.me/   → 200 (39 733 Б)
   Referer: https://google.com/       → 200 (39 716 Б)
   ```

   В HTML: `config` (реклама), `userParam` (token, domain, `refToken`, `loadId`)
   и `fileList` — дерево озвучек/сезонов/эпизодов с внутренними `id`.

2. Плеер сам делает `POST https://alloha.yani.tv/bnsi/movies/{id}`:

   ```
   Content-Type: application/x-www-form-urlencoded; charset=UTF-8
   X-Requested-With: XMLHttpRequest
   Origin: https://alloha.yani.tv
   Referer: <embed URL>
   borth: <64-hex>|<base64(random|unix_ts|base64(sig))>
   token=...&av1=true&autoplay=0
        &_ref=s1.<expires>.<random>.<base64(domain)>&lid=<id>&audio=&subtitle=
   ```

   `id` — из `fileList.active` (например, `1035771`), не `token_movie`.

3. Ответ — JSON:

   ```json
   {"skipTime":"136-226,1323-1449","removeTime":null,
    "hlsSource":[
      {"label":"(Russian) AniLibriaTV","audioId":"1","default":true,
       "quality":{"1080":"https://.../master.m3u8 or https://.../master.m3u8",
                  "720":"...","480":"...","360":"..."}},
      {"label":"(Japanese) Original","audioId":"2","quality":{...}}],
    "tracks":[{"kind":"captions","label":"(rus) Full","src":"https://...vtt"}],
    "hasEmbeddedAds":false,"type":"serial", ...}
   ```

   Ключевая ловушка: значение `quality[<q>]` — это **две ссылки через
   ` or `** (основной и резервный CDN). Нужно резать по ` or ` и брать первую
   (или вторую при отказе). Если не разрезать, URL получается с пробелами и
   `curl`/hls.js его отвергают.

4. `GET` ссылки качества. Нужен `Origin: https://alloha.yani.tv` (без него
   `403`, с ним `200`); Referer не нужен. Это master playlist с **одним**
   вариантом — качество выбирается самим URL, а не переключением внутри master.
   Субтитры из `tracks[].src` — WebVTT, тоже требуют `Origin`.

### 5.2 Почему нужен браузер

`borth` обязателен: если Playwright-роутом удалить заголовок из запроса плеера,
`/bnsi` отвечает `404`; с заголовком — `200`. Первая часть `borth` —
константа (`3db32f32...`), вторая — base64 от `nonce|unix_ts|подпись`.

Повторить запрос вне браузера не удалось:

- `curl`/Node с точной копией всех заголовков и тела, сразу после успешного
  запроса плеера → `404`;
- тот же `fetch` из самой страницы, с тем же `borth` → `404`;
- без `borth` из страницы → `404`.

То есть `borth` не просто «статический заголовок»: он привязан ко времени
и/или соединению, а генерирует его обфусцированный `app.*.js`. Точный механизм
не реверсирован (см. §13). Практический вывод: Alloha резолвится только
исполнением embed-страницы в браузерном движке (в Electron — скрытый
`BrowserWindow`) с перехватом ответа `/bnsi/movies/{id}`. Резолв срабатывает
сразу при загрузке iframe, кликать play не нужно.

### 5.3 Качества, аудио, субтитры

| Тайтл | Дорожек в `hlsSource` | Качества |
|---|---|---|
| 610 | 2 (`AniLibriaTV` ru, `Original` ja) | 360/480/720/1080 |
| 21747 | 1 (label `"1"`) | 360/480/720/1080 |
| 1486 | 9 (ru/uk/en/jp, MVO/дубляж/AVO) | 360/480/720/1080 |
| 10818 | 6 (ru/uk/be/kk/en) | 360/480/720/1080 |

Плюс `tracks[]` с WebVTT. `skipTime` («136-226,1323-1449») — готовые интервалы
OP/ED в секундах, их можно использовать для «Пропустить OP/ED».

### 5.4 Срок жизни и отказ

- `_ref` в теле — 24-часовой токен (`s1.<now+86400>...`).
- `borth` — короткоживущий, привязан к запросу.
- Master playlist отдаёт `Cache-Control: max-age=7200` и `Expires: +2 ч`;
  сколько живёт сама подписанная ссылка, не измерено.
- 404 без Referer на embed; 404 без/с неверным `borth`; 403 на CDN без
  `Origin`; пустой `hlsSource` → следующий хостинг-плеер.
- Реклама: pre-roll mp4 с `cdn.prestreamnos.to` + `pc.alloviewroll.com`;
  в самом HLS рекламы нет.

---

## 6. Aksor (`player_id = 1`)

### 6.1 Последовательность

1. `GET https://player.aksor.tv/video/{hash}` — 200, HTML-оболочка (в разметке
   остаются шаблоны `{{ video_url }}`, поток подтягивает JS).
2. `GET https://player.aksor.tv/api/video/{hash}` — 200 JSON, **без заголовков
   и cookies**:

   ```json
   {"id":"...","anime_id":1486,"episode":"1","studio_name":"Невафильм",
    "qualities":{"q1080":"https://old.tut-video.net/static13/video/a1486/Nevafilm/01/1080.mpd",
                 "q720":null,"q480":null,"q360":null,"q2k":null,"q4k":null},
    "next_ep_id":"..."}
   ```

3. `GET` ссылки из `qualities`. Это **MPEG-DASH** (`static` MPD), не HLS.
   CDN требует `Referer: https://player.aksor.tv/`; без него — `403`.

### 6.2 Качества и аудио

Во всех проверенных эпизодах (10818, 1486, 481, 662) заполнен только `q1080`,
остальные `null`. MPD содержит одну видео-репрезентацию и одну аудио (rus,
AAC 2.0). На 1486 фактический кадр 1920×1036 (кроп), на 10818 — 1440×1080.

`hls.js` MPD не играет: нужен Shaka Player/dash.js либо перепаковка в HLS.
Плеер Aksor сам собран на Shaka.

### 6.3 Срок жизни и отказ

- API-ответ не подписан; ссылка на CDN — обычный статический файл без
  `expires`/подписи в проверенных случаях.
- `qualities` может быть полностью `null` → следующий хостинг-плеер.
- 403 на CDN без Referer.

---

## 7. Yummy (`player_id = 12`)

### 7.1 Последовательность

1. `GET https://yummyplayer.me/player/{anime_id}/{episode}?...` **с Referer**
   (`https://ru.yummyani.me/`). Без Referer в HTML приходит пустой
   `<meta name="yp-token" content="">`, и API отвечает 401.
2. Из HTML взять `<meta name="yp-token" content="1798682941....">` — это
   подписанный токен примерно на 12 часов (`exp` в префиксе).
3. `GET https://yummyplayer.me/api/media/{anime_id}/episodes/{episode}` с
   `X-Player-Token: <yp-token>`; без токена — `401 {"detail":"Invalid player
   token"}`.
4. Ответ: `url` (MPD), `bases[]` (резервные CDN), `k` (base64 ключ),
   `tracks[]`, `p2p{tracker,stun}`, `thumbnails`, `skip`-поля.
5. `GET url` — публичный MPD, без заголовков. Но это **DASH**, и сегменты
   лежат в `enc/...`; init-сегмент — не ISO-BMFF, а зашифрованные байты.

### 7.2 Шифрование и качества

В MPD **нет** `ContentProtection`, то есть это не стандартный CENC/ClearKey.
`k` — 32-байтовый ключ, а JS плеера расшифровывает через `crypto.subtle`
(AES-CTR или AES-CBC в зависимости от трека) перед отдачей в Shaka. Поэтому:

- `ffprobe` на MPD падает: `Error when loading first fragment of playlist`,
  `Invalid data found when processing input`;
- `hls.js`/обычный DASH-плеер поток не откроет;
- чтобы использовать Yummy, нужно либо исполнять JS плеера, либо
  реверсировать схему шифрования (не сделано).

Качества: 480/720/1080. Аудио: `original` (ja), несколько `voiceover`/`dub`
(ru), `subs` (ru/en), `signs`; субтитры — ASS (`application/x-ass`).
На 610 — 10 дорожек, на 21747 — 20.

### 7.3 Срок жизни и отказ

- `yp-token` ~12 ч; `url` MPD сам по себе без подписи (проверено: открывается
  без токена), но без ключа бесполезен.
- 401 без `X-Player-Token`; пустой токен без Referer; `status` эпизода может
  быть `failed`/`partial`; нет `url` → следующий хостинг-плеер.

---

## 8. Форматы плейлистов

| Плеер | Формат | Master? | Сегменты | Примечание |
|---|---|---|---|---|
| Kodik | HLS | нет, media на каждое качество | TS (`seg-*.ts`) | выбор качества = выбор URL |
| CVH | HLS | да, 6 вариантов | fMP4/TS (OK CDN) | аудио вшито в вариант |
| Alloha | HLS | да, но 1 вариант на URL | fMP4 (`seg-*.m4s`) | качество и аудио выбираются URL |
| Aksor | DASH | MPD, 1 видео + 1 аудио | fMP4 (`chunk-*.m4s`) | HLS нет |
| Yummy | DASH | MPD, 3 видео + N аудио + ASS | зашифрованные fMP4 | HLS нет |

---

## 9. Срок жизни ссылок

| Плеер | Как выражен срок | Наблюдение |
|---|---|---|
| Kodik | подпись в пути `...:2026123019` | за 15 мин не изменилась; подмена → 403; точный TTL не измерен |
| CVH | `expires=<epoch>` в `hlsUrl` | ровно +24 ч, `srcIp=<IP>` |
| Alloha | `_ref` 24 ч; `borth` короткий; CDN `Expires` +2 ч | TTL самой HLS-ссылки не измерен |
| Aksor | нет подписи у CDN | статический файл |
| Yummy | `yp-token` ~12 ч | MPD без подписи, но зашифрован |

---

## 10. Геоблокировки, реклама, анти-embed

**Геоблокировки не проверены** — нет geo-ротации, все тесты с RU-IP. Что
известно:

- API отдаёт `blocked_in` у тайтла (у 10818 — `["IN"]`); как это влияет на
  плееры, не проверялось.
- Alloha при открытии вне iframe показывает «Контент не найден или недоступен
  в вашем регионе!» — это проверка `isFramed`, а не гео.
- CVH при открытии вне iframe редиректит на YouTube (rickroll) — тоже
  анти-embed, не гео.
- Yummy ограничивает встраивание через CSP `frame-ancestors` (только
  `*.yummyani.me`, `*.yummyplayer.me`).
- Kodik отдаёт плеер и вне iframe.

Реклама (без авторизации):

- Kodik: VAST `exchange.buzzoola.com` (в ответе `/ftor`), `advert_script` пуст.
- Alloha: pre-roll `cdn.prestreamnos.to/video/...mp4`, `pc.alloviewroll.com`,
  `hasEmbeddedAds`; в HLS-потоке рекламы нет.
- CVH: Yandex AdFox `yandex.ru/ads/adfox/.../getCode`.
- Yummy: Google IMA (`imasdk.googleapis.com/js/sdkloader/ima3.js`).

Прямые HLS/MPD, полученные по описанным путям, рекламных вставок не содержат —
реклама живёт в плеере, а не в плейлисте (на проверенных эпизодах).

---

## 11. Отказ и порядок деградации

### 11.1 Что считать отказом

Переходить к следующему хостинг-плееру, если:

1. в `/videos` нет записи с нужным `player_id` для этой озвучки/эпизода;
2. embed вернул не 200 (Alloha — 404 без Referer) или показал заглушку
   «недоступно в регионе» / редирект;
3. промежуточный API вернул не 200, пустой `links`/`hlsSource`/`qualities`,
   `status != OK`, `Error code: rs`;
4. m3u8/MPD не открывается (403/404/400) или `ffprobe` не видит ни одного
   видео-потока;
5. нет ни одного качества, которое умеет текущий плеер (для hls.js — если
   остался только DASH).

Не считать отказом: ошибки рекламных скриптов, отсутствие субтитров,
недоступность конкретного качества (нужно взять ближайшее меньшее).

### 11.2 Рекомендуемый порядок

По совокупности «стоимость резолва / надёжность / качество»:

1. **Kodik** — чистый HTTP, без Referer/cookies/iframe, HLS, до 720p. Самый
   дешёвый и предсказуемый путь.
2. **CVH** — чистый HTTP, HLS master до 1080p; нужен только `Origin` и
   браузерный UA. Лучшее качество среди «безбраузерных».
3. **Alloha** — HLS до 1080p, multi-audio и WebVTT; но требует скрытого
   `BrowserWindow` из-за `borth`. Ставить третьим, если не хотим тащить браузер
   в основной путь; если качество/дорожки важнее — можно поднять на первое
   место.
4. **Aksor** — только DASH, одно качество 1080p. Нужен Shaka/dash.js или
   перепаковка; зато простой API и часто есть там, где нет других (10818).
5. **Yummy** — DASH + собственное AES; без реализации расшифровки не играет.
   Последний резерв.

Важное ограничение: на 10818 HLS есть **только у Alloha** (Aksor — DASH).
Если скрытый браузер не внедряется, для таких тайтлов остаётся только DASH.
На 610/21747 HLS дают Kodik, CVH и Alloha; на 1486 — Kodik, CVH, Alloha.

Если приоритет — максимальное качество, а не стоимость: **CVH → Alloha →
Kodik → Aksor → Yummy** (CVH/Alloha дают 1080, Kodik — 720).

---

## 12. Тестовые потоки и `ffprobe`

### 12.1 Kodik (полный URL, 21747, эпизод 1, ключ `720`)

```
$ ffprobe -v error -show_entries stream=index,codec_name,codec_type,width,height,channels \
    -of compact \
    'https://p14.solodcdn.com/s/m/aHR0cHM6Ly9jbG91ZDIuc29sb2RjZG4uY29tL3VzZXJ1cGxvYWRzLzM5MjE3ZDgxLTVmNGYtNDQ1MC1hOWUzLThhYjkzNTUzNWJjYQ/0ecae735cd220f10886454da2330789a415e15f3a92297e906d59a9506264bd8:2026123019/720.mp4:hls:manifest.m3u8'
program|stream|index=0|codec_name=h264|codec_type=video|width=1280|height=720
stream|index=1|codec_name=aac|codec_type=audio|channels=2
stream|index=2|codec_name=timed_id3|codec_type=data

program|stream|index=0|codec_name=h264|codec_type=video|width=1280|height=720
stream|index=1|codec_name=aac|codec_type=audio|channels=2
stream|index=2|codec_name=timed_id3|codec_type=data
```

Ссылка подписана, срок — см. §9.

### 12.2 CVH (21747, озвучка AnimeVost, master)

```
$ ffprobe -v error -user_agent 'Mozilla/5.0 ... Chrome/131.0.0.0 Safari/537.36' \
    -show_entries stream=codec_type,codec_name,width,height -of compact \
    'https://vd686.okcdn.ru/video.m3u8?cmd=videoPlayerCdn&expires=...&srcIp=...&sig=...'
program|stream|codec_name=h264|codec_type=video|width=852|height=480
stream|codec_name=aac|codec_type=audio
program|stream|codec_name=h264|codec_type=video|width=426|height=240
...
program|stream|codec_name=h264|codec_type=video|width=1920|height=1080
```

Без браузерного UA — `400`; ссылка IP-привязана.

### 12.3 Alloha (10818, 720, первая аудиодорожка)

```
$ ffprobe -v error -headers $'Origin: https://alloha.yani.tv\r\n' \
    -show_entries stream=codec_type,codec_name,width,height -of compact \
    'https://55-51-88-r403.userplay.live/1/mTn4HFuNE3-.../master.m3u8'
program|stream|codec_name=h264|codec_type=video|width=960|height=720
stream|codec_name=aac|codec_type=audio
```

Полный URL — в сетевом журнале Playwright; он содержит ` or `-пару и живёт
ограниченное время.

### 12.4 Aksor (1486, 1080p, DASH)

```
$ ffprobe -v error -user_agent 'Mozilla/5.0' \
    -headers $'Referer: https://player.aksor.tv/\r\n' \
    -show_entries stream=codec_type,codec_name,width,height -of compact \
    'https://old.tut-video.net/static13/video/a1486/Nevafilm/01/1080.mpd'
program|stream|codec_name=h264|codec_type=video|width=1920|height=1036
stream|codec_name=aac|codec_type=audio|channels=2
```

### 12.5 Yummy (610, MPD) — не открывается

```
$ ffprobe -v error -show_streams \
    'https://a.tut-video.net/data/610/1/manifest/55f0cc87f10f/manifest.mpd'
[dash @ ...] Error when loading first fragment of playlist
...: Invalid data found when processing input
```

Причина — собственное AES-шифрование сегментов (§7.2).

---

## 13. Что осталось непроверенным

1. **Точный TTL Kodik.** Подпись `:2026123019` не менялась 15 минут; когда
   истекает и что происходит после — не измерено.
2. **TTL HLS-ссылки Alloha.** `_ref` — 24 ч, CDN `Expires` — +2 ч, но сама
   подписанная ссылка может жить иначе.
3. **Механизм `borth`.** Не реверсирован: привязка ко времени, соединению или
   TLS-отпечатку; повтор вне браузера не удался даже с точной копией запроса.
4. **Схема шифрования Yummy.** Ключ `k` (AES-256) и `crypto.subtle` видны в JS,
   но алгоритм (IV, режим, порядок) не восстановлен; стандартный CENC
   исключён (нет `ContentProtection`).
5. **Геоблокировки.** Все тесты с RU-IP; поведение Kodik/CVH/Alloha/Yummy за
   пределами RU и смысл `blocked_in` не проверены.
6. **Kodik 1080p.** В четырёх тайтлах не встретился; есть ли 1080p на других —
   неизвестно.
7. **Сопоставление `data.dubbing` ↔ `hlsSource[]` у Alloha.** Ответ содержит
   все дорожки, но надёжного правила «какая из них соответствует озвучке из
   API» нет; на 1486 `default:true` оказался на английском дубляже, а не на
   выбранной озвучке.
8. **CVH за пределами RU.** Зависимость от OK.ru/VK CDN может быть
   гео-ограничена; проверено только с RU-IP.
9. **Реклама в самом потоке.** На проверенных эпизодах HLS/MPD чистые; возможны
   ли серверные вставки на других эпизодах — не проверялось.
10. **Yummy P2P.** В ответе есть `p2p.tracker`; влияет ли он на воспроизведение
    без плеера — не проверялось.
