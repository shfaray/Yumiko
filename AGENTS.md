# Yumiko

Десктопный аниме-плеер: каталог и воспроизведение из YummyAnime, библиотека с прогрессом, офлайн-загрузки, встроенный плеер.

## Agent skills

### Issue tracker

Issues живут в GitHub Issues репозитория `shfaray/Yumiko`; карта Wayfinder — issue с меткой `wayfinder:map`. См. `docs/agents/issue-tracker.md`.

### Domain docs

Один контекст: `GLOSSARY.md` и `docs/adr/` в корне. См. `docs/agents/domain.md`.

## Стек

- Electron + React 19 + TypeScript + Vite.
- Плеер: `<video>` + `hls.js` в рендерере.
- Хранилище: SQLite через `better-sqlite3` + `drizzle-orm` в главном процессе.
- Стили: Tailwind CSS, Radix UI для диалогов, меню, табов.
- Состояние и данные: TanStack Query + Zustand.
- Тесты: Vitest для `core`, один Playwright-смоук на сценарий просмотра.
- Сборка: `electron-builder`, целевая платформа MVP — Linux AppImage.

## Договорённости

- Обсуждение и документация — по-русски; код, идентификаторы, имена файлов — по-английски.
- Доменные термины — из `GLOSSARY.md`; не вводить синонимы, помеченные в нём как `_Avoid_`.
- Решения, принятые в карте, не пересматривать молча: если код противоречит решению, поднять конфликт явно.
- Сетевые запросы к источнику — только из главного процесса; рендерер не ходит в `api.yani.tv` напрямую.
- Секреты, токены и cookies — только в главном процессе, никогда в рендерере и логах.
- Каждая новая зависимость должна быть оправдана задачей; не тащить библиотеку «на будущее».

## Команды

```bash
npm install         # зависимости
npm run dev         # Electron + Vite с HMR
npm run lint        # ESLint и запреты импортов между слоями
npm run typecheck   # tsc по двум проектным конфигурациям
npm test            # Vitest
npm run build       # production-сборка в out/
npm run package     # Linux AppImage в dist/
npm run db:generate # миграция drizzle после правки схемы
```

Спека — `docs/spec/mvp.md`; порядок реализации — §13. Решения, дорогие для смены, фиксируются в `docs/adr/`.
