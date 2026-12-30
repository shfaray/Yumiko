# Модель данных Yumiko

Решения тикета [#7 «Модель данных библиотеки, прогресса и загрузок»](https://github.com/shfaray/Yumiko/issues/7). Термины — по `GLOSSARY.md`.

Хранилище — SQLite (`better-sqlite3` + `drizzle-orm`), файл в `userData`. Все временные метки — Unix-секунды UTC. Миграции — `drizzle-kit`, применяются при старте до открытия окна.

## Таблицы

### `titles`

Снимок **тайтла** из источника: `id` (anime_id YummyAnime), `title`, `title_en`, `title_orig`, `year`, `type`, `status`, `description`, `episodes_total`, `poster_small`, `poster_medium`, `poster_big`, `poster_huge`, `ratings_json`, `genres_json`, `updated_at`.

`id` — первичный ключ. Снимок обновляется при открытии страницы тайтла и по правилам кеша (тикет #12).

### `progress`

**Позиция просмотра**. Ключ — `(title_id, episode_number)`.

Поля: `title_id`, `episode_number` (REAL — бывают 12.5), `position_seconds`, `duration_seconds`, `completed` (0/1), `last_dub`, `last_player_id`, `updated_at`.

### `library_entries`

**Запись библиотеки**. Ключ — `title_id`.

Поля: `title_id`, `status` (`watching` | `planned` | `completed` | `on_hold` | `dropped`), `created_at`, `updated_at`.

### `watch_history`

**История просмотра**. Ключ — `(title_id, episode_number)`; повторный просмотр обновляет строку, а не создаёт дубль.

Поля: `title_id`, `episode_number`, `position_seconds`, `watched_at`.

### `downloads`

**Загрузка**. Ключ — `(title_id, episode_number, dub, quality)`.

Поля: `id` (PK), `title_id`, `episode_number`, `dub`, `player_id`, `quality`, снимок названия и постера, `bytes_total`, `bytes_done`, `segments_total`, `segments_done`, `state` (`queued` | `running` | `paused` | `done` | `failed`), `error_code`, `created_at`, `updated_at`. Путь к файлу определяется по `id`.

Инвариант: `state = done` требует существующего файла; при старте приложения записи `running` переводятся в `paused`.

## Инварианты

1. **Единица прогресса — тайтл и номер эпизода.** Озвучка и хостинг-плеер — атрибуты последнего воспроизведения, а не часть ключа. Переключение озвучки не теряет позицию.
2. **Завершённость** вычисляется при записи: `completed = position_seconds / duration_seconds >= 0.85`. Порог — константа в `src/shared`, меняется только с миграцией.
3. **«Продолжить смотреть»** — до 10 карточек: по одной на тайтл, последний эпизод с `completed = 0` и `position_seconds > 0`, свежие по `updated_at` сверху. Тайтл в библиотеке и вне её — без разницы.
4. **Автопереход статуса** ровно один: старт эпизода ставит `watching`, если запись библиотеки уже есть. Запись не создаётся автоматически. `completed` — только вручную.
5. **История не удаляется автоматически** и не дублируется: одна строка на эпизод, `watched_at` обновляется.
6. **Удаление записи библиотеки** не трогает `progress`, `watch_history` и `downloads`.
7. **Загрузки независимы от прогресса**: эпизод может быть скачан в двух качествах и двух озвучках одновременно; ключ это допускает.
8. **Каскады**: удаление `titles` невозможно, пока есть связанные строки; сначала чистятся зависимые таблицы явной операцией.

## Сценарии для тестов

- Начать эпизод в озвучке A, на 12:00 переключить на озвучку B → позиция та же, `last_dub` = B.
- Досмотреть до 86% → `completed = 1`, эпизод уходит из «продолжить», на главной появляется следующий незавершённый эпизод тайтла.
- Пересмотреть эпизод → в `watch_history` одна строка с новой `watched_at`.
- Удалить тайтл из библиотеки → `progress` и `watch_history` на месте, «продолжить смотреть» по нему работает.
- Поставить загрузку 720p и 1080p одного эпизода → две строки, два файла.
- Перезапуск при `state = running` → `paused`, докачка продолжается.
- Тайтл с дробным номером (12.5) сортируется между 12 и 13.
