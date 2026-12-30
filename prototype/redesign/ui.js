/* Одноразовый макет. Нет IPC, источника и записи пользовательских данных. */
const root = document.querySelector('#window')
const variantParam = new URLSearchParams(location.search).get('variant') || location.hash.slice(1)
const state = {
  variant: variantParam === 'aurora' ? 'aurora' : 'cinema',
  page: 'home', size: 'auto', banner: 0, title: 0, previous: 'home',
  query: '', genre: '', year: '', theme: 'dark', accent: '', gradient: true,
  motion: !matchMedia('(prefers-reduced-motion: reduce)').matches, density: 'normal',
  dub: 'Оригинал · субтитры', saved: new Set(), notice: ''
}
const nav = [
  ['home', 'Главная', 'M3 10 12 3l9 7v10h-6v-6H9v6H3z'],
  ['catalog', 'Каталог', 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z'],
  ['', 'Библиотека', 'M5 3h14v18l-7-4-7 4z'],
  ['', 'История', 'M3 12a9 9 0 1 0 3-7L3 8m0-5v5h5m4-1v6l3 2'],
  ['', 'Загрузки', 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5'],
  ['settings', 'Настройки', 'M4 5h16M4 12h16M4 19h16M8 3v4m8 3v4m-6 3v4']
]
const icon = (path) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`
const searchIcon = icon('M16 16l5 5M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0z')
const escapeText = (value) => String(value).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c])
const picture = (id, portrait = false) => `<img src="${artwork[id][portrait ? 'poster' : 'wide']}" alt="" decoding="async" draggable="false">`
const currentVariant = () => state.variant === 'cinema' ? 'Cinema' : 'Aurora'
const meta = (id) => `<span>${titles[id][2]}</span><span>${titles[id][3]}</span><span class="rating">★ ${titles[id][4]}</span>`
const savedButton = (id) => `<button class="secondary" data-save="${id}" aria-pressed="${state.saved.has(id)}">${state.saved.has(id) ? '✓ В библиотеке' : '+ В библиотеку'}</button>`
const headline = (kicker, title, note = '') => `<div class="heading"><p class="eyebrow">${kicker}</p><h1 tabindex="-1">${title}</h1>${note ? `<p class="subtext">${note}</p>` : ''}</div>`

function shell(content) {
  const active = state.page === 'title' ? state.previous : state.page
  return `<div class="titlebar"><span><b>✿</b> Yumiko</span><span class="chrome" aria-hidden="true">—　□　×</span></div>
    <div class="shell"><nav class="rail" aria-label="Разделы приложения">
      ${nav.map(([page, name, path], i) => `<button ${page ? `data-page="${page}"` : 'disabled'} class="${i === 5 ? 'bottom' : ''}" ${active === page ? 'aria-current="page"' : ''} aria-label="${name}" title="${page ? name : `${name} — вне этого прототипа`}">${icon(path)}<span>${name}</span></button>`).join('')}
    </nav><div class="desk"><header class="topbar"><span class="crumb">${state.page === 'title' ? 'Тайтл' : nav.find(([page]) => page === state.page)[1]}</span><button class="quick-search" data-page="catalog" data-focus-search>${searchIcon}<span>Поиск по каталогу</span><kbd>/</kbd></button></header>
    <main id="screen" class="screen page-${state.page}" tabindex="-1">${content}</main></div></div>
    <div class="toast" role="status" ${state.notice ? '' : 'hidden'}>${escapeText(state.notice)}</div>`
}

function poster(id) {
  return `<button class="poster-card" data-title="${id}"><span class="cover">${picture(id, true)}<span class="score">★ ${titles[id][4]}</span></span><strong>${titles[id][0]}</strong><small>${titles[id][2]} · ${titles[id][3]}</small></button>`
}

function watchCard(id, episode, progress) {
  return `<button class="watch" data-title="${id}"><span class="watch-art">${picture(id)}<i class="play-mark">▶</i></span><span class="watch-copy"><strong>${titles[id][0]}</strong><small>Эпизод ${episode} · ${progress}%</small><span class="progress" style="--progress:${progress}%"></span></span></button>`
}

function home() {
  const id = state.banner
  const [name, , year, genre, score, tint, , , description] = titles[id]
  const cinema = state.variant === 'cinema'
  const queue = [watchCard(1, 4, 63), watchCard(2, 2, 24), watchCard(3, 7, 78)].join('')
  const picks = [0, 1, 2].map(i => `<button class="pick" data-banner="${i}" aria-pressed="${i === id}" aria-label="Баннер: ${titles[i][0]}">${picture(i)}<span>0${i+1}</span></button>`).join('')
  const hero = `<section class="hero" style="--tint:${tint}"><div class="hero-art">${picture(id)}</div><div class="hero-copy">
      <p class="eyebrow">${cinema ? '✦　В центре внимания' : '◌　На вечер'}</p><h1 tabindex="-1">${name}</h1>
      <div class="meta"><span>${year}</span><span>${genre}</span><span class="rating">★ ${score}</span></div>
      <p class="synopsis">${description}</p><div class="actions"><button class="primary" data-title="${id}">▶　К эпизодам</button>${savedButton(id)}</div></div>
      <div class="picks" aria-label="Выбор баннера">${picks}</div></section>`
  const watching = `<section class="watching"><div class="section-title"><h2>Продолжить смотреть</h2><span>03</span></div><div class="watch-items">${queue}</div></section>`
  return `<div class="home-layout">${hero}${watching}</div>${[
    ['Новинки', [3,4,2,0,7]], ['Онгоинги', [9,0,2,4,3]], ['Популярное', [0,2,1,9,4]]
  ].map(([label, ids]) => `<section class="shelf"><div class="section-title"><h2>${label}</h2><button data-page="catalog" class="text-button">В каталог ↗</button></div><div class="poster-grid">${ids.map(poster).join('')}</div></section>`).join('')}`
}

function catalogResults() {
  const ids = titles.map((_, i) => i).filter(i => {
    const [name, , year, genre] = titles[i]
    return (!state.genre || genre === state.genre) && (!state.year || year === state.year)
      && (!state.query || name.toLowerCase().includes(state.query.trim().toLowerCase()))
  })
  if (!ids.length) return '<div class="empty"><h2>Ничего не найдено</h2><button class="secondary" data-reset>Сбросить фильтры</button></div>'
  if (state.variant === 'cinema') return `<div class="poster-grid results-grid">${ids.map(poster).join('')}</div>`
  return `<div class="result-list">${ids.map(id => `<button class="result" data-title="${id}"><span class="result-art">${picture(id)}</span><span class="result-copy"><strong>${titles[id][0]}</strong><small>${titles[id][2]} · ${titles[id][3]}　<span class="rating">★ ${titles[id][4]}</span></small><span class="excerpt">${titles[id][8]}</span></span><span class="chevron" aria-hidden="true">↗</span></button>`).join('')}</div>`
}

function catalog() {
  const select = (key, label, values) => `<label>${label}<select data-setting="${key}"><option value="">Все</option>${values.map(value => `<option ${value === state[key] ? 'selected' : ''}>${value}</option>`).join('')}</select></label>`
  return `${headline('Найти что посмотреть', 'Каталог')}<label class="search-field">${searchIcon}<input aria-label="Поиск по названию" type="search" placeholder="Поиск по названию" value="${escapeText(state.query)}" data-query></label><div class="catalog-layout"><aside class="filters" aria-label="Фильтры"><strong>Фильтры</strong>${select('genre', 'Жанр', ['Драма', 'Фэнтези', 'Приключения'])}${select('year', 'Год', ['2026', '2025', '2024'])}<button data-reset class="text-button">Сбросить</button></aside><div id="results">${catalogResults()}</div></div>`
}

function titlePage() {
  const id = state.title
  const [name, episode, , , , tint, , , description] = titles[id]
  const episodes = [episode, 'Дорога домой', 'Встречный свет', 'После заката']
  return `<button class="text-button back" data-page="${state.previous}">← ${state.previous === 'catalog' ? 'К каталогу' : 'На главную'}</button>
    <div class="title-layout" style="--tint:${tint}"><section class="title-top"><div class="title-art">${picture(id, state.variant === 'cinema')}</div><div class="title-copy">${headline('Карточка тайтла', name)}<div class="meta">${meta(id)}</div><p class="synopsis">${description}</p><div class="actions"><button class="primary" data-episode="1">▶　Эпизод 1</button>${savedButton(id)}</div></div></section>
    <section class="episodes"><div class="section-title"><h2>Эпизоды</h2><select data-setting="dub" aria-label="Озвучка">${['Оригинал · субтитры','Студийная озвучка'].map(dub => `<option ${dub === state.dub ? 'selected' : ''}>${dub}</option>`).join('')}</select></div>
      ${episodes.map((name, i) => `<button class="episode" data-episode="${i+1}"><span class="episode-number">0${i+1}</span><span><strong>${name}</strong><small>Эпизод ${i+1} · ${24-i} мин</small></span><span class="episode-play" aria-hidden="true">▶</span></button>`).join('')}
    </section></div>`
}

function settings() {
  const option = (key, value, label) => `<button data-option="${key}:${value}" aria-pressed="${state[key] === value}">${label}</button>`
  const check = (key, title, note) => `<label class="toggle-row"><span><strong>${title}</strong><small>${note}</small></span><input type="checkbox" data-setting="${key}" ${state[key] ? 'checked' : ''}></label>`
  const choices = `<section class="controls"><h2>Оформление</h2><div class="control"><strong>Тема</strong><div class="segments" aria-label="Тема">${option('theme', 'dark', 'Тёмная')}${option('theme','light','Светлая')}</div></div>
    <div class="control"><strong>Акцент</strong><div class="swatches">${[['','Акцент варианта'],['#66c6ac','Мятный'],['#e9a96e','Персиковый'],['#85b8f4','Голубой']].map(([value, label]) => `<button class="swatch" style="--swatch:${value || 'var(--default-accent)'}" data-option="accent:${value}" aria-pressed="${state.accent === value}" aria-label="${label}" title="${label}"></button>`).join('')}<label class="custom-color"><input type="color" aria-label="Произвольный акцент" value="${state.accent || (state.variant === 'cinema' ? '#f3a9bb' : '#cdbbff')}" data-setting="accent"></label></div></div>
    ${check('gradient', 'Фоновые градиенты', 'Подкрашивать фон приложения')}${check('motion', 'Анимации', 'Мягкая смена баннера и экранов')}
    <div class="control"><strong>Плотность карточек</strong><div class="segments" aria-label="Плотность карточек">${option('density','normal','Обычная')}${option('density','compact','Плотная')}</div></div>
    <button class="text-button" data-reset-look>Вернуть оформление варианта</button></section>`
  const preview = `<section class="preview"><p class="eyebrow">Предпросмотр</p><div class="mini-hero">${picture(0)}<div><small>В центре внимания</small><h2>${titles[0][0]}</h2><span class="mini-primary">▶　К эпизодам</span></div></div><div class="mini-posters">${[1,2,3,4].map(id => `<span>${picture(id, true)}</span>`).join('')}</div></section>`
  return `${headline('Рабочее пространство', 'Настройки')}<div class="settings-layout">${choices}${preview}</div>`
}

const screens = { home, catalog, title: titlePage, settings }
function render(preserve = false) {
  const scroll = preserve ? root.querySelector('main')?.scrollTop : 0
  const focused = preserve && document.activeElement?.closest('#window')
    ? [...document.activeElement.attributes].find(attribute => attribute.name.startsWith('data-'))
    : null
  root.dataset.variant = state.variant
  root.dataset.theme = state.theme
  root.dataset.density = state.density
  root.dataset.gradient = String(state.gradient)
  root.dataset.motion = String(state.motion)
  root.style.setProperty('--scene', titles[state.page === 'title' ? state.title : state.banner][5])
  applyAccent()
  root.innerHTML = shell(screens[state.page]())
  root.querySelector('main').scrollTop = scroll || 0
  document.querySelector('#variant').textContent = currentVariant()
  if (focused) root.querySelector(`[${focused.name}="${CSS.escape(focused.value)}"]`)?.focus({ preventScroll: true })
}

function applyAccent() {
  if (!state.accent) {
    root.style.removeProperty('--accent')
    root.style.removeProperty('--accent-text')
    return
  }
  const channels = state.accent.slice(1).match(/../g).map(hex => {
    const channel = parseInt(hex, 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  const luminance = channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722
  root.style.setProperty('--accent', state.accent)
  root.style.setProperty('--accent-text', luminance > .179 ? '#000' : '#fff')
}

function switchVariant() {
  state.variant = state.variant === 'cinema' ? 'aurora' : 'cinema'
  try {
    const url = new URL(location.href)
    url.searchParams.set('variant', state.variant)
    history.replaceState(null, '', url)
  } catch {
    location.hash = state.variant
  }
  render(true)
}

function resize() {
  const stage = root.parentElement
  if (state.size === 'auto') {
    stage.removeAttribute('style')
    for (const key of ['width','height','transform']) root.style.removeProperty(key)
    return
  }
  const width = Number(state.size)
  const height = width === 900 ? 600 : 800
  const scale = Math.min(1, (innerWidth-16)/width, (innerHeight-65)/height)
  stage.style.width = `${width*scale}px`
  stage.style.height = `${height*scale}px`
  root.style.width = `${width}px`
  root.style.height = `${height}px`
  root.style.transform = `scale(${scale})`
}

function showPage(page, focusSearch = false) {
  state.page = page
  state.notice = ''
  render()
  root.querySelector(focusSearch ? '[data-query]' : 'h1')?.focus({ preventScroll: true })
}

let noticeTimer
function notify(message) {
  clearTimeout(noticeTimer)
  state.notice = message
  const toast = root.querySelector('.toast')
  toast.hidden = false
  toast.textContent = message
  noticeTimer = setTimeout(() => {
    state.notice = ''
    root.querySelector('.toast').hidden = true
  }, 3500)
}

document.addEventListener('click', event => {
  const button = event.target.closest('button')
  if (!button) return
  const { cycle, size, page, title, banner, save, option, episode } = button.dataset
  if (cycle !== undefined) switchVariant()
  if (size) {
    state.size = size
    document.querySelectorAll('[data-size]').forEach(control => control.setAttribute('aria-pressed', String(control === button)))
    resize()
  }
  if (page) showPage(page, button.hasAttribute('data-focus-search'))
  if (title !== undefined) {
    state.title = Number(title)
    state.previous = state.page
    showPage('title')
  }
  if (banner !== undefined) {
    state.banner = Number(banner)
    render(true)
  }
  if (save !== undefined) {
    const id = Number(save)
    if (state.saved.has(id)) state.saved.delete(id)
    else state.saved.add(id)
    render(true)
    notify(state.saved.has(id) ? 'Добавлено в библиотеку' : 'Убрано из библиотеки')
  }
  if (option) {
    const [key, value] = option.split(':')
    state[key] = value
    render(true)
  }
  if (episode) notify(`Эпизод ${episode} · ${state.dub}. Воспроизведение в макете не подключено.`)
  if (button.hasAttribute('data-reset')) {
    Object.assign(state, { query: '', genre: '', year: '' })
    render(true)
    root.querySelector('[data-query]').focus()
  }
  if (button.hasAttribute('data-reset-look')) {
    Object.assign(state, { theme: 'dark', accent: '', gradient: true, motion: !matchMedia('(prefers-reduced-motion: reduce)').matches, density: 'normal' })
    render(true)
    root.querySelector('[data-reset-look]').focus()
  }
})

root.addEventListener('input', event => {
  if (event.target.hasAttribute('data-query')) {
    state.query = event.target.value
    root.querySelector('#results').innerHTML = catalogResults()
  }
  if (event.target.dataset.setting === 'accent') {
    state.accent = event.target.value
    applyAccent()
    root.querySelectorAll('.swatch').forEach(button => button.setAttribute('aria-pressed', 'false'))
  }
})

root.addEventListener('change', event => {
  const { target } = event
  const key = target.dataset.setting
  if (!key || key === 'accent') return
  state[key] = target.type === 'checkbox' ? target.checked : target.value
  if (key === 'year' || key === 'genre') root.querySelector('#results').innerHTML = catalogResults()
  if (key === 'gradient' || key === 'motion') root.dataset[key] = String(state[key])
})

addEventListener('keydown', event => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.target.closest('input,textarea,select,[contenteditable]')) return
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault()
    switchVariant()
  }
  if (event.key === '/') {
    event.preventDefault()
    showPage('catalog', true)
  }
})
addEventListener('resize', resize)
render()
