# Yumiko

Десктопный аниме-плеер: каталог и воспроизведение из внешнего источника, личная библиотека с прогрессом, офлайн-загрузки.

## Статус

Спека MVP собрана — `docs/spec/mvp.md`. Реализация идёт по этапам §13 спеки; карта решений закрыта. Карта Wayfinder — issue с меткой `wayfinder:map` в [Issues](https://github.com/shfaray/Yumiko/issues?q=label%3Awayfinder%3Amap).

## Рамки MVP

- Один источник — YummyAnime (`api.yani.tv`), собственный TypeScript-адаптер.
- Electron + React + TypeScript + Vite.
- Встроенный плеер на `hls.js` в рендерере.
- SQLite (`better-sqlite3` + `drizzle`) в главном процессе.
- Экраны: главная, каталог/поиск, тайтл, плеер, библиотека, история, загрузки, настройки.
- Пропуск OP/ED и полный цикл офлайн-загрузок.
- Интерфейс на русском, тёмная тема, сборка AppImage для Linux.

Вне рамок MVP: Aniyomi-расширения, синхронизация с трекерами, аккаунт YummyAnime, Android, синхронизация между устройствами.

## Команды

```bash
npm install        # зависимости; better-sqlite3 приходит prebuilt под Node-API
npm run dev        # Electron + Vite с HMR
npm run lint       # ESLint, включая запреты импортов между слоями
npm run typecheck  # tsc для main/preload/core/shared и renderer
npm test           # Vitest: core, настройки, БД, IPC
npm run build      # production-сборка в out/
npm run test:e2e   # после build; нужны ffmpeg и графическая сессия или xvfb-run
npm run package    # AppImage в dist/
npm run db:generate # миграция drizzle после правки src/main/db/schema.ts
```

Смоук-тест использует локальные фикстуры и не требует доступа к источнику. Для проверки «Картинки в картинке» в графической сессии запустите `YUMIKO_CHECK_PIP=1 npm run test:e2e`.

Если AppImage не запускается через FUSE, используйте `APPIMAGE_EXTRACT_AND_RUN=1 ./dist/Yumiko-0.1.0.AppImage`.

## Документация для агентов

- `AGENTS.md` — договорённости и точки входа.
- `docs/agents/issue-tracker.md` — где живут тикеты и как с ними работать.
- `docs/agents/domain.md` — как читать доменную документацию.
- `GLOSSARY.md` — язык проекта.

## Лицензия

GPL-3.0.
