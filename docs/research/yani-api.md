# Карта API api.yani.tv для MVP

Статус: проверено живыми запросами 30.12.2026, ветка `research/yani-api`.
Тикет: #3 «Карта API api.yani.tv для MVP».

Область: сценарий «главная → каталог/поиск → страница тайтла → список эпизодов → выбор хостинг-плеера».
Извлечение **потока** (HLS/MP4) из хостинг-плееров в эту карту не входит — см. раздел 9 (открытые вопросы).

Методика: `curl` с заголовками `Lang: ru`, `X-Application: wawegr8j13it4rdw`, тело усечено, размеры в байтах —
`size_download` без сжатия. Публичная OpenAPI-спека найдена и сверена с фактическими ответами:
`https://api.yani.tv/swagger.json` (v1.0.1, 498 КБ, 144 пути). Все утверждения ниже, где это возможно,
подтверждены и спекой, и живым ответом; расхождения отмечены явно.

---

## 1. Базовый протокол

### 1.1 База и заголовки

| Что | Значение |
|---|---|
| База | `https://api.yani.tv` (в спеке `servers[0].url`; HTTP/2, TLS) |
| Документация | `https://api.yani.tv/swagger` (Swagger UI + `GET /swagger.json`) |
| Сайт | `https://ru.yummyani.me` (SPA; запросы в API идут из браузера) |
| `Lang` | `ru` \| `en` \| `uk` \| `jp`; иначе — `Accept-Language`, иначе `ru` |
| `X-Application` | публичный токен приложения (по документации обязателен) |
| `Authorization` | `Yummy <token>` — токен пользователя |
| `Vary` | `json` (по умолчанию) \| `json5` \| `xml`; меняет `Content-Type` ответа |
| `Accept` | для картинок: `image/avif,image/webp` — иначе JPEG худшего качества |

`Lang` реально работает только для `ru`/`en`:

```
$ curl -s -H 'Lang: en' https://api.yani.tv/anime/111 | jq -c '{title:.response.title, g:[.response.genres[0:2][].title]}'
{"title":"Naruto","g":["Shōnen","Comedy"]}

$ curl -s -H 'Lang: uk' https://api.yani.tv/anime/111 | jq -r '.response.title'
Наруто          # uk и любой неизвестный Lang (jp, xx, de) откатываются на ru
```

`Vary` переключает только сериализацию, структура та же:

```
$ curl -s -H 'Vary: xml' https://api.yani.tv/anime/10818 | head -c 60
<response><duration>89643</duration><description>Мир разделён на четыре народа…

$ curl -s -H 'Vary: json5' https://api.yani.tv/anime/10818 | head -c 40
{response:{duration:89643,description:'Мир разделён …
```

### 1.2 Конверт ответа

Успех — объект с ключом `response` (всегда), плюс иногда `warnings`:

```json
{"warnings":[{"code":"unknown_parameter","message":"Parameter limit is undefined"}],
 "response":{ … }}
```

Ошибка — плоский объект без `response`:

```json
{"error":"Not found.","error_title":"Error","error_code":4,"error_name":"Error"}
```

Наблюдённые варианты полей: `error` (текст для лога, иногда для показа), `error_title` (короткий заголовок),
`error_code` (число), `error_name` (машинное имя), `oauth_error` (для 401/403).

`warnings` — не ошибка: неизвестный query-параметр не ломает запрос, а попадает в `warnings`.
Это удобный способ проверять имена параметров.

### 1.3 Коды ошибок

| HTTP | `error_code` | `error_name` | Пример `error` |
|---|---|---|---|
| 400 | 3 | `Error` | `Argument 'limit' error: 50 is not in range 0-30` |
| 400 | 3 | `Error` | `Parameter q is required` |
| 400 | 3 | `Error` | `minimum query length = 3` |
| 400 | 3 | `Error` | `Value 3 is not in enum ["released","ongoing","announcement","announce","0","1","2"]` |
| 400 | 3 | `ArgumentsError` | `Неверные параметры запроса.` + `oauth_error: invalid_request` |
| 401 | 1 | `NotAuthorizedException` | `Для совершения данного действия необходимо авторизоваться`, `oauth_error: unauthorized` |
| 401 | 1 | `NotAuthorizedException` | то же, `oauth_error: invalid_token` (токен был, но плохой/просрочен) |
| 401 | 2 | `Error` | `У вас нет прав на совершение данного действия.` (напр. `/video/watch-history`) |
| 403 | 2 | `UserNotFoundException` | `Пользователь с таким логином не найден` |
| 404 | 4 | `Error` | `Not found.` (в т.ч. неизвестный метод — 405 не отдаётся) |
| 420 | — | — | капча (описана в доке, живьём не воспроизводилась: нужен реальный логин) |

Тексты `error_title` бывают русские (`Ошибка`, `Ошибка доступа`, `Доступ запрещён`, `Пользователь не найден`)
и английские (`Error`). Для UI безопаснее брать свой текст, а `error_name`/`error_code` — для логики.

### 1.4 Что такое `X-Application` и обязателен ли он

По документации: «For authorizing your application, you are **REQUIRED** to get the token from
`yummyani.me/dev/applications` by creating a new application. Public token **required to be passed** in
`X-Application` header».

Фактически **на анонимных GET он не проверяется**. Проверено:

```
$ for p in /feed /anime/10818/videos /anime/catalog /anime/schedule /anime/genres; do
    curl -s -o /dev/null -w '%{http_code} %{size_download}\n' https://api.yani.tv$p; done
200 532274
200 64093
200 388226
200 375854
200 10423
# те же байты, что и с правильным X-Application; отсутствие заголовка и мусор ('zzzzz') разницы не дают
```

Сайт сам шлёт `X-Application: 1-bju0-ww9s67ec2` (найдено в `/assets/index-legacy-*.js` рядом с
`l.headers.Authorization="Yummy ".concat(s)`) и `Vary`, `Lang`. Значение из тикета `wawegr8j13it4rdw` —
другой публичный токен, тоже работает.

Вывод для MVP: заголовок шлём всегда (это требование ToS и способ не выстрелить себе в ногу, если
проверку включат), но завязываться на его валидацию как на индикатор нельзя. Запасной токен/регистрация
своего приложения на `yummyani.me/dev/applications` — задача на этап перед релизом.

---

## 2. Главная

Один запрос: `GET /feed`. Параметр один — `watches` (для «продолжить просмотр»).

```
GET /feed?watches=<video_id>:<end_time>:<date>   # массив, можно повторять
```

Формат: `watches=680963:1400:1798000000`. Без него `last_watches: []`.

Размер: 532 274 Б сырых / ~129 678 Б gzip. TTFB ~0.2 с.

Структура `response`:

| Ключ | Кол-во | Что это | Поля элемента |
|---|---|---|---|
| `top_carousel` | `{season, year, items[27]}` | карусель сезонных анонсов (зима 2027) | `anime_id, anime_url, title, description, poster, rating{average,counters}` |
| `new` | 18 | новые тайтлы | `anime_id, anime_url, title, description, poster, created_at` |
| `new_videos` | 20 | новые эпизоды | + `video_id, ep_title, dub_title, player_title, date` |
| `schedule` | 300 | онгоинги с датой следующей серии | + `episodes{aired,count,next_date,prev_date}` |
| `announcements` | 20 | анонсы/новинки (те же поля, что `new`) | `anime_id, anime_url, title, description, poster, created_at` |
| `collections` | 10 | подборки | `id, title, description, owner, animes, poster_previews, likes, views` |
| `posts` | `{items, types}` | новости/статьи сайта | `title, content_preview, category, preview_image, created_at` |
| `blogger` | `{videos, people}` | блогерские видео (YouTube embed) | `id, title, iframe_url, previews, views, likes` |
| `recommends` | 0 | персональные рекомендации | анонимно пусто, вероятно нужен токен |
| `last_watches` | 0 | «продолжить» | заполняется из `watches` |

Ключевой факт: **«новинки», «онгоинги», «новые эпизоды» — это не отдельные эндпоинты, а секции `/feed`.**
Отдельных `/anime/catalog/new|popular|ongoing` не существует (404). Альтернатива для «онгоингов» —
`GET /anime/schedule` (300 элементов, 375 854 Б): `anime_id, anime_url, title, description, poster, episodes`.

Случайный тайтл: `GET /anime?sort=random&limit=1`. Проверено — выдача меняется от запроса к запросу:

```
$ curl -s 'https://api.yani.tv/anime?limit=3&sort=random' | jq -c '[.response[].anime_id]'
[7745,43007,32456]
$ …повтор
[37462,37286,4752]
```

Отдельного `/anime/random` нет (404).

---

## 3. Поиск

Два пути, оба рабочие:

| | `GET /search` | `GET /anime?q=` |
|---|---|---|
| Параметры | `q`, `offset`, `limit` (по умолчанию **5**) | `q` + все фильтры каталога |
| Лимит | 0–30 (больше → 400) | 1–100 |
| Минимальная длина `q` | **3** | **2** |
| Поля элемента | 16: без `genres` | 17: с `genres` |
| Сортировка | по релевантности | по `sort` (по умолчанию `top`) |

`/search` — только строка. Любой дополнительный параметр даёт `warnings`, но не фильтрует:

```
$ curl -s 'https://api.yani.tv/search?q=naruto&genres=63&limit=3' | jq -c '{warnings,n:(.response|length)}'
{"warnings":[{"code":"unknown_parameter","message":"Parameter genres is undefined"}],"n":3}
```

Проверка параметров:

```
$ curl -s 'https://api.yani.tv/search?q=naruto&limit=50'
{"error":"Argument 'limit' error: 50 is not in range 0-30","error_title":"Ошибка","error_code":3,"error_name":"Error"}   # HTTP 400

$ curl -s 'https://api.yani.tv/search?q=ab'
{"error":"minimum query length = 3", … }   # HTTP 400

$ curl -s 'https://api.yani.tv/search?q=zzzzqqqxxx'
{"response":[]}                             # HTTP 200, пустой массив, не 404
```

`/anime?q=` — единственный способ искать **с фильтрами**. Работает:

```
$ curl -s 'https://api.yani.tv/anime?q=магия&status=ongoing&limit=5' | jq -c '[.response[].title]'
["Рыцари магии (2026)"]

$ curl -s 'https://api.yani.tv/anime?q=наруто&genres=63&limit=5' | jq -c '[.response[].title]'
["Наруто","Наруто: Ураганные хроники","Наруто: Весна юности Рока Ли","Наруто (новый сериал)","Наруто: Великая Миссия! Защитить принцессу Страны снега"]
```

Что ищется: русские названия и латиница в транслитерации (`naruto` → «Наруто»). Совпадения по
`other_titles` не подтверждены: `q=avatar` не нашёл «Аватар: Легенда об Аанге», хотя в `other_titles`
есть `Avatar: The Last Airbender`. Японские названия не ищутся (`shingeki` → мусор).
Обрезка пробелов есть (`"naruto  "` работает).

Пагинации-метаданных нет: только `offset`/`limit`, ни `total`, ни `X-Total-Count` в заголовках.
Конец выдачи определяется короткой страницей.

Пустой результат: `200 {"response":[]}`. Неизвестный `q`-параметр — `warnings`, не ошибка.

---

## 4. Каталог

### 4.1 Справочники

`GET /anime/catalog` — «загрузочный» эндпоинт для экрана каталога. Параметров нет (лишние → `warnings`).
Размер 388 226 Б / 76 588 gzip — самый тяжёлый после `/feed`.

```json
{"response":{
  "data":[ … 24 тайтла, полный объект тайтла, отсортированы по top.global 1..24 … ],
  "genres":{
    "genres":[{"title":"Бисёнэн","href":"bisenen","value":2,"more_titles":["Бисёнен"],"group_id":-1}, …103 шт],
    "groups":[{"title":"Японские","id":-1},{"title":"Классические","id":-2},{"title":"Другие жанры","id":-3}]
  },
  "types":[{"count":9004,"type":{"name":"Сериал","value":1,"shortname":"ТВ","alias":"tv"}}, …5 шт]
}}
```

`GET /anime/genres` — то же дерево без `data`/`types`, 10 423 Б: `{genres:[…], groups:[…]}`.
`GET /anime/counts/types` — только типы со счётчиками.
`GET /anime/genres/{id}` — жанр с `description` и `sub_genres`.

Замечание: `data` в `/anime/catalog` — не «все тайтлы», а 24 верхушки `top.global`; вложенные объекты
тяжёлые (описание + `viewing_order`), отсюда 388 КБ. Для фильтров достаточно `/anime/genres` + `/anime/counts/types`.

### 4.2 Фильтры `GET /anime`

| Параметр | Тип | Значения (из ошибки/enum) |
|---|---|---|
| `q` | string | поиск, минимум 2 символа |
| `genres` | array | id жанров; `63`, `63,64` или `genres=63&genres=64`; несколько = **AND** |
| `exclude_genres` | array | те же id, исключение |
| `types` | array | `0..7` \| `tv,movie,shortfilm,ova,special,shorttv,ona` |
| `status` | array | `released,ongoing,announcement,announce,0,1,2` |
| `translates` | array | `1,4,5,6,7` \| `full,dubbing,multivoice,onevoice,single,twovoice,duet,subtitles` |
| `season` | array | `1..4` \| `winter,spring,summer,fall,autumn` |
| `min_age` | array | `1..5` → G, PG, PG-13, R-17+, R+ |
| `from_year`, `to_year` | int | год |
| `ep_from`, `ep_to` | int | число эпизодов |
| `min_rating`, `max_rating` | number | рейтинг сайта |
| `min_rating_counters`, `max_rating_counters` | int | число оценок |
| `ids` | array | точечная выборка по id (для библиотеки) |
| `studio_ids`, `director_ids` | array | |
| `worldart_ids`, `mal_ids`, `kp_ids`, `shikimori_ids` | array | внешние id |
| `exclude_list` | array | исключить по id списка пользователя (нужен токен) |
| `require_fields` | array | «только с непустым полем» — **синтаксис не подтверждён**, см. §9 |
| `sort` | string | `title,year,rating,rating_counters,views,top,random,id` |
| `sort_forward` | bool | по умолчанию `true` |
| `limit` | int | 1–100, по умолчанию 20 |
| `offset` | int | по умолчанию 0 |

Ловушка: **`sort_forward=true` — это по возрастанию**. Чтобы получить «лучшее сначала», нужно
`sort_forward=false`. Значение по умолчанию — `sort=top`, `sort_forward=true`, то есть TOP от 1-го места:

```
$ curl -s 'https://api.yani.tv/anime?limit=3' | jq -c '[.response[]|{id:.anime_id,top:.top.global}]'
[{"id":10818,"top":1},{"id":1486,"top":2},{"id":24920,"top":3}]

$ curl -s 'https://api.yani.tv/anime?limit=3&sort=views&sort_forward=false' | jq -c '[.response[]|{id:.anime_id,v:.views}]'
[{"id":985,"v":15003061},{"id":24,"v":14183135},{"id":51,"v":13956283}]
```

Побочный эффект: `sort=views` со значением по умолчанию отдаёт записи с `views: 0`, а `sort=year` —
`year: 0` (мусорные/незаполненные записи всплывают первыми). Для «популярного» и «нового» нужен
`sort_forward=false` и, желательно, `min_rating_counters`.

Формат ответа: `{"response":[…]}` — массив полных объектов тайтла (17 полей, см. §5), без обёртки пагинации.

Пустая выборка: `200 {"response":[]}`.

---

## 5. Страница тайтла

`GET /anime/{id}` — по числовому id; `GET /anime/{alias}` — по слагу (`avatar-legenda-ob-aange`).
Один и тот же обработчик, отличить нельзя, кроме как по содержимому. `?need_videos=true` добавляет
массив `videos` (тот же формат, что `/videos`): 13 952 Б → 78 042 Б, экономит один запрос.

Неизвестный id/слаг → `404 {"error":"Not found.", …}`.

Ответ (реальный, усечён):

```json
{"response":{
  "anime_id":10818,"anime_url":"avatar-legenda-ob-aange",
  "title":"Аватар: Легенда об Аанге","year":2005,
  "type":{"name":"ONA","value":7,"shortname":"ONA","alias":"ona"},
  "anime_status":{"value":0,"title":"вышел","alias":"released","class":""},
  "season":1,
  "min_age":{"value":2,"title":"PG","title_long":"PG (для детей)"},
  "episodes":{"count":61,"aired":61,"next_date":0,"prev_date":0},
  "views":2196133,"duration":89643,
  "rating":{"average":9.43942093475981,"counters":4490,"kp_rating":0,"imdb_rating":0,
            "shikimori_rating":0,"anidub_rating":0,"myanimelist_rating":0,"worldart_rating":0},
  "poster":{"fullsize":"//static.yani.tv/posters/full/1636669570.jpg", …},
  "translates":[{"value":1,"title":"Полное дублирование","href":"dubbing"}],
  "source":{"value":1,"title":"Оригинал","alias":"original"},"original":"Оригинал",
  "blocked_in":["IN"],
  "top":{"global":1,"category":1},
  "genres":[{"id":8,"alias":"senen","title":"Сёнэн"},{"id":15,"alias":"drama","title":"Драма"}],
  "studios":[{"id":10565,"title":"Nickelodeon Animation Studio","uri":"nickelodeonanimation"}],
  "creators":[{"id":8023,"title":"Хоаким Дос Сантос","url":"/catalog/director/8023"}],
  "other_titles":["Avatar: The Last Airbender","Аватар: Легенда про Аанга", …],
  "remote_ids":{"worldart_id":547,"kp_id":401152,"shikimori_id":0,"myanimelist_id":0,"imdb_id":"", …},
  "viewing_order":[ … ], "random_screenshots":[ … ],
  "comments_count":627,"reviews_count":1,"collections_count":19,"lists_count":29263,
  "trailers_count":0,"blogger_videos_count":0,"partner_videos_count":0,"posts_count":2,
  "created_at":0,"description":"Мир разделён на четыре народа…"
}}
```

Полный список полей — 36 при анонимном доступе (37 с `need_videos`). В OpenAPI описан ещё `user`
(список/избранное), но анонимно он отсутствует; появляется с токеном.

`duration` — суммарная длительность всех серий в секундах (89 643 с ≈ 61×24 мин).

### 5.1 Постеры: какой URL под какую ширину

Замерено на реальном изображении (`ffprobe`), размеры совпадают с описанием в спеке:

| Ключ | URL | Формат | Размер | Вес |
|---|---|---|---|---|
| `small` | `//static.yani.tv/posters/small/{id}.webp` | WebP | 33×47 | 0.8 КБ |
| `medium` | `…/medium/{id}.webp` | WebP | 184×260 | 12 КБ |
| `big` | `…/big/{id}.webp` | WebP | 250×350 | 21 КБ |
| `huge` | `…/huge/{id}.avif` | AVIF | 400×560 | 37 КБ |
| `mega` | `…/mega/{id}.avif` | AVIF | 570×800 | 28 КБ |
| `fullsize` | `…/full/{id}.jpg` | JPEG | 784×1200 | 142 КБ |

Важно: URL **протокол-относительные** (`//static.yani.tv/...`) — приложению нужно подставлять `https:`.
Расширение жёстко привязано: `big/*.jpg` → 404, `big/*.webp` → 200. Спека называет `big` AVIF — это
ошибка спеки, фактически WebP.

Рекомендация для списков: `medium` (184×260) для карточек, `big` для крупных постеров, `fullsize`
только для страницы тайтла/офлайна.

Кеш картинок: `cache-control: max-age=31536000` (год) — их можно кешировать на диск.

### 5.2 Рейтинги

```json
"rating":{"average":8.66,"counters":7034,"kp_rating":7.8,"imdb_rating":8.4,
          "shikimori_rating":8.42,"anidub_rating":0,"myanimelist_rating":8.03,"worldart_rating":0}
```

`average` — рейтинг сайта (10-балльный), `counters` — число оценок. Внешние источники: Кинопоиск,
IMDb, Shikimori, MyAnimeList, AniDB, WorldArt. Любой может быть `0` — это «нет данных», а не «ноль».
`worldart_rating` помечен в спеке как deprecated (удаление после 2027-03-18).

Распределение оценок: `GET /anime/{id}/rates` (и алиас `/rate`), публично:

```
$ curl -s https://api.yani.tv/anime/610/rates
{"response":[{"rating":10,"count":3747},{"rating":9,"count":1147}, … {"rating":1,"count":103}]}
```

### 5.3 Порядок просмотра франшизы

`viewing_order` — цепочка связанных тайтлов с порядком и типом связи:

```
$ curl -s https://api.yani.tv/anime/21747 | jq -c '[.response.viewing_order[]|{id:.anime_id, i:.data.index, t:.data.text}]'
[{"id":177,"i":0,"t":"альтернативная история"},{"id":178,"i":1,"t":"адаптация манги"},
 {"id":11090,"i":2,"t":"дополнение"},{"id":176,"i":3,"t":"дополнение"},
 {"id":7170,"i":4,"t":"дополнение"},{"id":10457,"i":5,"t":"ответвление сюжета"},
 {"id":21747,"i":6,"t":"продолжение"},{"id":44999,"i":7,"t":"продолжение"}]
```

Элемент: `anime_id, anime_url, title, year, poster, type, anime_status, description, data{id, index, text},
user{list{list,is_fav,is_sub}}`. Сортировать по `data.index`, подписывать — `data.text`.
Может быть `[]` (нет франшизы) или один элемент (сам себя), как у 10818.

### 5.4 Скриншоты

`random_screenshots` — массив 5 или 60 элементов (0 у части тайтлов и **всегда 0 в списках** `/anime` и
`/anime/catalog`; заполняется только в `/anime/{id}`):

```json
{"time":-21,"id":316904,"episode":"1",
 "sizes":{"small":"https://i.kodikres.com/screenshots/video/46644/1.jpg",
          "full":"https://i.kodikres.com/screenshots/video/46644/1.jpg"}}
```

`time` — секунда в эпизоде (отрицательные значения встречаются), `episode` — номер строкой.
Хостинг `i.kodikres.com` отвечает `302` на CDN (`cloud2.solodcdn.com`) — нужно следовать редиректам.
По спеке `small` = 250×150 WebP, `full` = Full HD AVIF; на практике оба URL — один JPEG, `Accept`
ничего не изменил.

### 5.5 Прочее на странице

| Что | Запрос | Примечание |
|---|---|---|
| Похожие | `GET /anime/{id}/recommendations?limit=24&offset=0&from_ai=true` | `from_ai=true` — алгоритм сайта, `false` — пользовательские; при `false` `limit` игнорируется (просил 3, получил 9). Анонимно работает |
| Подборки | `GET /anime/{id}/collections` | 5 шт у 610; `id,title,animes,poster_previews,likes,views,owner` |
| Трейлеры | `GET /anime/{id}/trailers` | часто `{"response":[]}` |
| Обзоры | `GET /anime/{id}/reviews` | `{can_add, reviews}` |
| Комментарии | `GET /comments/anime/{id}` | `{comments, isMod}`, публично |
| Статистика списков | `GET /anime/{id}/lists` | публично, `[{list_id:0,count:1304}, …]` |
| Подписки | `GET /anime/{id}/subscriptions` | 401 без токена |

Связанные тайтлы через `/similar`, `/related`, `/franchise` — **404**. Только `recommendations` + `viewing_order`.

---

## 6. Эпизоды и хостинг-плееры

`GET /anime/{id}/videos` — один плоский массив; параметров нет. 10818: 122 записи / 64 093 Б (4.5 КБ gzip).
10468: 368 записей / 204 475 Б.

```json
{"video_id":680963,
 "data":{"player":"Плеер Alloha","dubbing":"Арт-Дубляж","player_id":2},
 "author":{"avatars":{"small":"//static.yani.tv/img/no-photo.avif", …},"roles":[]},
 "number":"1","date":1723557191,
 "iframe_url":"https://alloha.yani.tv/?token_movie=d9a17e70501e90d29994419cd7575e&season=1&episode=1&token=8b5512267a2a52e9de06d67d342e0c",
 "index":0,
 "skips":{"opening":null,"ending":{"time":1401,"length":19}},
 "views":1663,"duration":1412}
```

Поля (сверено со схемой `GetAnimeIdVideosResponse`):

| Поле | Смысл |
|---|---|
| `video_id` | id видео (для `PUT /video/{id}`, `watches` в `/feed`) |
| `number` | номер эпизода, **строка**, всегда целое в проверенных тайтлах |
| `data.dubbing` | название озвучки, свободный текст: `"Озвучка AniLibria"`, `"Субтитры AniLibria"`, `"Арт-Дубляж"` |
| `data.player` / `data.player_id` | хостинг-плеер: `1` Aksor, `2` Alloha, `3` CVH, `4` Kodik, `12` Yummy |
| `iframe_url` | embed-страница хостинг-плеера, уже с токенами |
| `index` | глобальный порядковый номер видео в тайтле, уникален (1..N), но массив по нему **не отсортирован** |
| `skips.opening` / `skips.ending` | `{time, length}` в секундах от начала эпизода; `null` — нет метки |
| `date` | unix-время публикации видео |
| `views`, `duration` | просмотры и длительность эпизода (сек) |
| `author` | загрузчик (для блогерских видео); обычно пустышка `no-photo` |

### 6.1 Структура: озвучка → плеер → эпизод

Массив сгруппирован: сначала все эпизоды одной озвучки у одного плеера, потом следующего плеера и т.д.
`number` **повторяется** для каждой пары (озвучка, плеер). 10468 (12 серий):

```
$ jq -r '.response | group_by(.data.dubbing) | map({dub:.[0].data.dubbing,n:length,players:(map(.data.player)|unique)})|.[]|@json' v.json
{"dub":"Озвучка AniLibria","n":47,"players":["Плеер Alloha","Плеер CVH","Плеер Kodik","Плеер Yummy"]}
{"dub":"Озвучка AniDUB","n":35,"players":["Плеер CVH","Плеер Kodik","Плеер Yummy"]}
{"dub":"Субтитры AniLibria","n":23,"players":["Плеер CVH","Плеер Yummy"]}
… всего 14 озвучек
```

Алгоритм для UI:

1. `unique(data.dubbing)` → вкладки/селект озвучек (в примере выше 12 озвучек + 2 «Субтитры …»).
2. Для выбранной озвучки: `unique(data.player_id)` → список хостинг-плееров.
3. Для выбранного плеера: отфильтровать по `number`, отсортировать по `Number(number)` → список эпизодов.
4. Выбор эпизода → `iframe_url` этого видео и есть «выбор хостинг-плеера».

Проверка полноты: `max(number) == episodes.count` (10818: 61/61, 21747: 13/13, 610: 25/25).
Отдельного поля «сезон» у видео нет — номера сквозные внутри тайтла, деление на сезоны только через
`viewing_order` (отдельные тайтлы) — см. §9.

### 6.2 Тайминги OP/ED

`skips.opening` часто `null` (у 10818 первая серия без OP), `skips.ending` обычно есть.
`time` — начало интервала, `length` — длительность в секундах. Пример: `{"time":1401,"length":19}` при
`duration:1412`. Для UI: кнопка «Пропустить опенинг» появляется, если `now in [time, time+length]`.
Проверить, что отсчёт от нуля эпизода, а не от какого-то `start`, нечем — других полей нет.

### 6.3 Если видео нет

```
$ curl -s -o /dev/null -w '%{http_code}\n' https://api.yani.tv/anime/99999999/videos
200
$ curl -s https://api.yani.tv/anime/27428/videos
{"response":[]}
```

**Несуществующий тайтл и тайтл без видео неотличимы** — оба `200` с пустым массивом. Проверять наличие
видео нужно до перехода на экран эпизодов (или брать `episodes.aired` из тайтла).

### 6.4 Где заканчивается API

`iframe_url` — единственное, что отдаёт API. Внутри уже embed-страница хостинга со своими правилами:

```
$ curl -s -o /dev/null -w '%{http_code}\n' 'https://alloha.yani.tv/?token_movie=…&token=…'
404        # без Referer
$ curl -s -o /dev/null -w '%{http_code}\n' -H 'Referer: https://ru.yummyani.me/' '…тот же URL'
200        # 81 КБ HTML плеера
```

Плюс сам плеер проверяет, что он в iframe (`isFramed` → «Контент не найден или недоступен в вашем регионе»).
В HTML лежит `fileList` (озвучки × сезоны × эпизоды, 63 КБ JSON) и скрипты, но **прямого `*.m3u8` в
разметке нет** — поток запрашивается уже из JS плеера. Это отдельная задача (см. §9).

Наблюдённые хосты:

| `player_id` | Название | Хост embed |
|---|---|---|
| 1 | Плеер Aksor | `player.aksor.tv/video/{hash}` |
| 2 | Плеер Alloha | `alloha.yani.tv/?token_movie=…&translation=…&season=…&episode=…&token=…` |
| 3 | Плеер CVH | `ru.yummyani.me/iframeCVH.html?dubbing_code=…&anime_id=…&episode=…` |
| 4 | Плеер Kodik | `kodikplayer.com/season/{id}/{hash}/720p?…` |
| 12 | Плеер Yummy | `yummyplayer.me/player/{anime_id}/{episode}?default_audio=…` |

Токены в URL (`token_movie`, `token`) — не пользовательские, а подписанные ссылки; время жизни не проверял.

---

## 7. Анонимный доступ и сессия

### 7.1 Без токена доступно

Главная (`/feed`), каталог (`/anime`, `/anime/catalog`, `/anime/genres`, `/anime/genres/{id}`,
`/anime/counts/types`), поиск (`/search`), тайтл (`/anime/{id}` и по слагу), эпизоды
(`/anime/{id}/videos`), рекомендации, трейлеры, обзоры, комментарии, подборки, расписание,
статистика списков (`/anime/{id}/lists`), `/pages/{type}`, `/swagger.json`.

`GET /video/last-watches` анонимно отдаёт `{"response":[]}` — не 401, а пустоту.

### 7.2 Требует `Authorization: Yummy <token>`

`/profile`, `/profile/token`, `/profile/notifications`, `/apps`, `/anime/{id}/list*` (свои списки),
`/anime/{id}/rate` (PUT/DELETE), `/anime/{id}/subscriptions`, `/video/watch-history`,
`/video/{id}` (PUT/DELETE), все `/dialogs*`, `/users/{id}/lists` (свой), `/edits/*` (создание/голоса).

### 7.3 Как выглядит отсутствие/истечение сессии

```
# нет заголовка
401 {"error":"Для совершения данного действия необходимо авторизоваться",
     "error_code":1,"error_name":"NotAuthorizedException","error_title":"Ошибка доступа",
     "oauth_error":"unauthorized"}

# заголовок есть, токен плохой/просрочен
401 {…то же…, "oauth_error":"invalid_token"}
```

Схема авторизации не проверяется: `Authorization: Yummy abc`, `Bearer abc` и просто `abc` дают
одинаковый `invalid_token`. Пустой заголовок (`Yummy-Token:`) = «нет токена» (`unauthorized`).

По документации: токен живёт 2 недели, продлевать `GET /profile/token` раз в 2–3 дня; логин —
`POST /profile/login` с `{login (email), password, recaptcha_response, need_json}`, при брутфорсе `420`
и HCaptcha с `site_key = b1847961-208e-4a90-9671-1e6bba9e0b36`.

Для MVP-библиотеки: можно вообще обойтись без аккаунта Yummy (свой SQLite), а токен понадобится только
если захотим синхронизацию списков/истории с сайтом.

---

## 8. Кеширование и лимиты

### 8.1 Заголовки кеша

Проверено на `/anime/{id}`, `/videos`, `/anime/catalog`, `/anime/genres`, `/search`, `/feed`,
`/anime/schedule`, `/recommendations`:

```
cache-control: no-store
```

**Ни `ETag`, ни `Last-Modified`, ни `Expires`, ни `Vary: Accept-Encoding` в ответах нет.** Условные
запросы бессмысленны. Кешировать приходится самому (TanStack Query + своя персистентность).

Есть `access-control-allow-origin: *` — CORS открыт (для нас не важно: по AGENTS.md сеть только из
главного процесса).

Кешируются только статические картинки: `static.yani.tv` → `cache-control: max-age=31536000`.

### 8.2 Сжатие и размеры

Сервер отдаёт gzip, если попросить (`content-encoding: gzip`); без `Accept-Encoding` — сырой JSON.
Разница существенная:

| Запрос | Сырой | gzip |
|---|---|---|
| `/feed` | 532 274 | 129 678 |
| `/anime/catalog` | 388 226 | 76 588 |
| `/anime/schedule` | 375 854 | 97 316 |
| `/anime?limit=100` | 309 217 | 69 682 |
| `/anime/10468/videos` | 204 475 | — |
| `/anime/10818/videos` | 64 093 | 4 513 |
| `/anime/10818/recommendations` | 54 022 | — |
| `/anime/{id}` | 13 952 | 4 028 |
| `/anime/genres` | 10 423 | — |
| `/search?q=naruto` | 11 766 | — |

TTFB `/feed` ~0.20 с, полный ответ ~0.40 с (из нашей сети).

### 8.3 Лимиты частоты

Заголовков `X-RateLimit-*` / `Retry-After` не видел ни разу. 60 параллельных запросов к `/anime/10818`
и 40 параллельных к `/search?q=naruto` (валидный запрос) — все `200`, ни одного `429`. То есть в разумных пределах (единицы запросов в секунду)
ограничений не заметно, но и гарантии нет: лимит может быть per-app и включаться на больших объёмах.
Для MVP: один `/feed` + кеш, запросы по требованию экрана, без префетча всего каталога.

---

## 9. Экран → запросы → поля, и что осталось непроверенным

| Экран | Запросы | Нужные поля |
|---|---|---|
| Главная | `GET /feed?watches=…` | `top_carousel.items[]`, `new[]`, `new_videos[]` (`video_id` — сразу в плеер), `schedule[]`, `collections[]`, `posts.items[]`, `last_watches[]` |
| Каталог (фильтры) | `GET /anime/genres`, `GET /anime/counts/types` | `genres[].{value,href,title,group_id}`, `groups[]`, `types[].{count,type.alias}` |
| Каталог (выдача) | `GET /anime?genres=&types=&status=&from_year=&to_year=&sort=&sort_forward=false&limit=24&offset=` | `anime_id, anime_url, title, year, type.alias, rating.average, poster.medium, episodes.count, anime_status.alias, genres[]` |
| Поиск | `GET /anime?q=…&<фильтры>` (или `GET /search?q=&limit=30`) | как в каталоге (+ `genres` есть только у `/anime`) |
| Тайтл | `GET /anime/{id}` (+ `?need_videos=true` — экономит запрос) | `title, description, year, type, anime_status, min_age, episodes.{count,aired,next_date}, rating.*, poster.{medium,big,fullsize}, genres[], studios[], creators[], translates[], viewing_order[], random_screenshots[], duration, views` |
| Похожее/франшиза | `GET /anime/{id}/recommendations?limit=12`, `viewing_order` из тайтла | `anime_id, title, poster.medium, year, rating.average`, `data.index`, `data.text` |
| Эпизоды | `GET /anime/{id}/videos` | `data.dubbing`, `data.player_id`, `data.player`, `number`, `video_id`, `skips.{opening,ending}.{time,length}`, `duration` |
| Выбор плеера | ничего нового | `iframe_url` выбранного видео |
| «Продолжить» | `GET /feed?watches=video_id:end:date`, `PUT /video/{id}` (токен) | `last_watches[]` |

### Открытые вопросы

1. **Поток.** Как из `iframe_url` получить HLS — не выяснено. Нужен отдельный ресёрч по 4–5 хостингам
   (Referer, iframe-проверка, подписанные ссылки, срок жизни токена). Это блокер воспроизведения и,
   вероятно, главный риск MVP.
2. **`blocked_in`.** У 10818 `["IN"]` (Индия). Как API ведёт себя при заходе из «заблокированной» страны —
   не проверялось (нет geo-ротации). Возможен пустой каталог/ошибка у части пользователей.
3. **Библиотечные статусы.** `PUT /anime/{id}/list` принимает `list: enum [0,1,2,3,5]`, а статистика
   `/anime/{id}/lists` отдаёт 7 значений `0..6`. Сопоставление id → «смотрю / в планах / просмотрено /
   отложено / брошено» не подтверждено.
4. **`require_fields`** — по спеке «только с непустым полем», но `?require_fields=rating` и
   `?require_fields[]=rating` дают пустую выборку. Синтаксис неизвестен.
5. **Сессии.** Полный цикл логина (email + пароль + HCaptcha + `420`) не прогонялся — нет аккаунта.
   Неизвестно, как ведёт себя `invalid_token` при параллельных запросах и есть ли refresh-куки.
6. **Лимиты.** 429 не воспроизведён; реальный порог (per-IP? per-app?) неизвестен.
7. **Сезоны внутри тайтла.** У видео нет поля `season`; у 10818 61 серия и 4 записи `viewing_order` —
   как сайт делит их на сезоны, не выяснено.
8. **Поиск по `other_titles`.** `q=avatar` не нашёл «Аватар», хотя `Avatar: The Last Airbender` есть в
   `other_titles`. Нужна серия тестов, если это важно для UX.
9. **`translates` (тип озвучки) vs `data.dubbing`.** Первое — enum для фильтра тайтлов, второе — свободный
   текст на уровне видео (`"Озвучка X"`, `"Субтитры X"`). Жёсткой связи между ними не нашёл.
10. **Список хостинг-плееров.** Эндпоинта-справочника нет; id (1/2/3/4/12) собраны из выдачи. Полный
    список и стабильность id не гарантированы.
11. **`from_ai=false`** в рекомендациях игнорирует `limit` (просил 3, вернул 9).
12. **`/pages/{type}`** отдаёт HTML страниц сайта (privacy, copyright, rules, faq, about-site) — можно
    переиспользовать для экрана «О проекте», но рендерить чужой HTML в приложении не стоит.

---

## 10. Правовые и ToS-риски

Публичная документация есть: `https://api.yani.tv/swagger` и `https://api.yani.tv/swagger.json` (OpenAPI
v1.0.1), с примером на Python и ссылкой на стороннюю библиотеку. Первая же строка описания спеки:

> **ONLY FOR PERSONAL USE!!!** For commercial use write me in telegram or email.
> For authorizing your application, you are **REQUIRED** to get the token from
> `yummyani.me/dev/applications` by creating a new application.

То есть API открыт, но лицензия — «только для личного использования», а для коммерческого нужно
договариваться с владельцем. Регистрация приложения и `X-Application` — заявленное требование, которое
сейчас не проверяется технически, но это не разрешение его игнорировать. Контент сайта — любительские
переводы и фрагменты материалов «для ознакомительного просмотра» (`/pages/copyright`), сам сайт
позиционируется как каталог-агрегатор; это не даёт нам прав на контент и не снимает рисков ни с
источника, ни с приложения, которое его использует. Практические выводы: (1) регистрируем своё
приложение и шлём честный `X-Application`, а не чужой; (2) не перегружаем API и кешируем у себя;
(3) в интерфейсе явно указываем источник; (4) считаем дефолтом «личное некоммерческое использование»
и пересматриваем это до любого публичного релиза — вопрос к владельцу, а не к нам.
