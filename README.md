<div align="center">
  <img src="docs/yumiko.svg" width="104" height="104" alt="Логотип Yumiko">
  <h1>Yumiko</h1>
  <p><strong>Десктопный аниме-плеер для Linux</strong></p>
  <p>Ищите аниме в каталоге YummyAnime, ведите свою библиотеку и скачивайте эпизоды, чтобы смотреть их без интернета.</p>
  <p>
    <a href="#скриншоты">Скриншоты</a> ·
    <a href="#установка">Установка</a> ·
    <a href="#разработка">Разработка</a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/Linux-AppImage-f5aabd" alt="Linux AppImage">
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-8c76c5" alt="Лицензия GPL-3.0"></a>
  </p>
</div>

## Возможности

- Находите тайтлы по названию, фильтруйте их по жанру, типу, статусу и году. Быстрый поиск открывается по `Ctrl+K`.
- Выбирайте эпизод и озвучку, регулируйте скорость воспроизведения. Если у потока несколько вариантов качества, их можно переключать во встроенном плеере. Опенинг и эндинг можно пропустить, если источник указал их границы.
- Добавляйте тайтлы в личную библиотеку. Yumiko сохраняет позицию просмотра, а из истории можно вернуться к эпизоду.
- Скачивайте эпизоды в выбранном качестве и открывайте их из раздела «Загрузки» без сети.
- Меняйте тему, цвет акцента и плотность карточек. Интерфейс на русском.

## Скриншоты

<table>
  <tr>
    <th>Главная</th>
    <th>Каталог</th>
  </tr>
  <tr>
    <td><a href="docs/screenshots/home.webp"><img src="docs/screenshots/home.webp" width="450" alt="Главная с подборкой тайтлов и новинками"></a></td>
    <td><a href="docs/screenshots/catalog.webp"><img src="docs/screenshots/catalog.webp" width="450" alt="Каталог с поиском, фильтрами и сеткой постеров"></a></td>
  </tr>
  <tr>
    <th>Страница тайтла</th>
    <th>Настройки</th>
  </tr>
  <tr>
    <td><a href="docs/screenshots/title.webp"><img src="docs/screenshots/title.webp" width="450" alt="Страница тайтла с описанием, эпизодами и озвучками"></a></td>
    <td><a href="docs/screenshots/settings.webp"><img src="docs/screenshots/settings.webp" width="450" alt="Настройки оформления с предпросмотром темы и акцента"></a></td>
  </tr>
</table>

Скриншоты сняты в Yumiko на демонстрационных данных. Нажмите на снимок, чтобы открыть его в полном размере.

## Установка

Скачайте AppImage для Linux x86-64 из [последнего релиза](https://github.com/shfaray/Yumiko/releases/latest). Переименуйте скачанный файл в `Yumiko.AppImage`, затем откройте терминал в папке с файлом:

```bash
chmod +x ./Yumiko.AppImage
./Yumiko.AppImage
```

Чтобы собрать AppImage самостоятельно, клонируйте репозиторий и запустите команды в его корне. Для сборки используйте Node.js 24, как в CI.

```bash
npm ci
npm run package
appimage="./dist/Yumiko-$(node -p 'require("./package.json").version').AppImage"
"$appimage"
```

Если AppImage не запускается через FUSE, задайте `APPIMAGE_EXTRACT_AND_RUN=1` перед командой запуска. Например, для скачанного файла:

```bash
APPIMAGE_EXTRACT_AND_RUN=1 ./Yumiko.AppImage
```

## Разработка

Yumiko работает на Electron, React, TypeScript и Vite. За воспроизведение HLS отвечает `hls.js`. Библиотека и позиции просмотра хранятся локально в SQLite (`better-sqlite3` и Drizzle).

```bash
npm ci               # установить зависимости
npm run dev          # запустить приложение с горячей перезагрузкой
npm run lint         # проверить код и границы импортов
npm run typecheck    # проверить типы
npm test             # запустить Vitest
npm run build        # собрать приложение в out/
npm run test:e2e     # проверить приложение после сборки
npm run db:generate  # создать миграцию после изменения схемы БД
```

Для E2E-тестов нужен `ffmpeg`. Запускайте их в графической сессии или через `xvfb-run`. Тесты используют локальные фикстуры и не требуют доступа к YummyAnime. Чтобы проверить режим «Картинка в картинке» в графической сессии, запустите `YUMIKO_CHECK_PIP=1 npm run test:e2e`.

В [MVP](docs/spec/mvp.md) один источник: YummyAnime. Расширения Aniyomi, вход в аккаунт YummyAnime, Android и синхронизация с трекерами или между устройствами в MVP не входят.

Решения собраны в [картах Wayfinder](https://github.com/shfaray/Yumiko/issues?q=label%3Awayfinder%3Amap), договорённости по работе с репозиторием описаны в [AGENTS.md](AGENTS.md), термины проекта собраны в [глоссарии](GLOSSARY.md).

## Лицензия

[GNU General Public License v3.0](LICENSE).
