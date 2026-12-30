/* Оригинальные векторные иллюстрации. Один набор для обоих вариантов. */
const titles = [
  ['Последний поезд в Хосино', 'Ночной экспресс', '2026', 'Драма', '8,9', '#eaa0a4', '#3e365b', '#1a253b', 'Пока цветёт сакура, последний поезд уходит за пределы карты. Юна садится в него с одной целью: вернуть письмо, которое никогда не должно было дойти.', 'rail'],
  ['Там, где спит море', 'Тихая гавань', '2025', 'Фэнтези', '8,6', '#e5cc99', '#466281', '#163d51', 'За отливом открывается дорога к городу, которого не видно ни на одной карте. Хару отправляется туда на рассвете.', 'sea'],
  ['Город бумажных фонарей', 'Огни на воде', '2026', 'Приключения', '8,7', '#ef9b64', '#673756', '#302444', 'Раз в год жители посылают фонари вниз по реке. В этом году один из них возвращается с ответом.', 'city'],
  ['Сад за облаками', 'Седьмой склон', '2025', 'Фэнтези', '8,2', '#c8ddb0', '#597e7a', '#244250', 'На перевале, которого не достигает снег, Лин находит оранжерею, где выращивают погоду.', 'forest'],
  ['Орбита дождя', 'Сигнал в полночь', '2026', 'Приключения', '8,4', '#c1b6f4', '#373d73', '#171e41', 'Последний метеоролог на орбитальной станции ловит сигнал с планеты, которую оставили десятилетия назад.', 'city'],
  ['Белые острова', 'Навстречу ветру', '2024', 'Приключения', '7,9', '#accbd7', '#546c8c', '#344163', 'Два картографа отправляются к архипелагу, острова которого меняют положение после каждого шторма.', 'sea'],
  ['Кленовые письма', 'Письмо для Мики', '2024', 'Драма', '8,1', '#fbc080', '#92605b', '#4e3942', 'Осень в маленьком городе начинается, когда на старом клёне появляются письма без адреса.', 'forest'],
  ['Дом по ту сторону снега', 'Окно на север', '2025', 'Драма', '8,3', '#f1c9d4', '#616597', '#35446e', 'Маленькая гостиница принимает путешественников, которых метель застала между двумя мирами.', 'rail'],
  ['Маяк на краю лета', 'Звук прибоя', '2025', 'Драма', '8,0', '#ffd8aa', '#6a7185', '#365462', 'Дежурство на маяке становится для Аки последним приключением перед отъездом из родного города.', 'sea'],
  ['Лисья тропа', 'Красная лента', '2026', 'Фэнтези', '8,5', '#e6bd88', '#786354', '#4a454a', 'Лесная тропа ведёт туда, куда из её путников пока не возвращался никто.', 'forest']
]

function art(index, portrait = false) {
  const [, , , , , glow, sky, land, , scene] = titles[index]
  let seed = 1627 + index * 1921
  const rand = () => ((seed = Math.imul(1664525, seed) + 1013904223 | 0) >>> 0) / 4294967296
  const repeat = (n, draw) => Array.from({ length: n }, (_, i) => draw(i)).join('')
  const grain = repeat(420, () => `<circle cx="${(rand()*1000).toFixed(1)}" cy="${(rand()*500).toFixed(1)}" r="${(.3+rand()*1.8).toFixed(1)}" fill="${rand()>.5?'white':land}" opacity=".14"/>`)
  const stars = repeat(115, () => `<circle cx="${(rand()*1000).toFixed(1)}" cy="${(rand()*320).toFixed(1)}" r="${(.3+rand()*1.6).toFixed(1)}" fill="${glow}" opacity="${(.15+rand()*.65).toFixed(2)}"/>`)
  const mountains = repeat(4, i => {
    const points = repeat(33, x => `${x*33},${Math.round(253+i*39 + Math.sin(x*.46+i*2)*41 + Math.sin(x*1.8+i)*12+rand()*17)} `)
    return `<polygon points="0,500 ${points} 1056,500" fill="${i%2 ? land:sky}" opacity="${.42+i*.17}"/>`
  })
  const train = `<path d="M0 477 601 337 1000 387V500H0" fill="${land}"/><path d="M0 478 602 372 1000 423M0 497 604 379 1000 447" fill="none" stroke="${glow}" stroke-opacity=".39" stroke-width="2"/>
    <path d="M457 354 760 286Q781 282 803 293L931 357V408L755 345 457 377Z" fill="#232338" stroke="${glow}" stroke-opacity=".32" stroke-width="2"/>
    <path d="M458 355 758 288 928 358" stroke="${glow}" stroke-opacity=".55" fill="none"/>
    ${repeat(17, i => `<path d="M${464+i*17} ${358-i*3.8}l11 -2v10l-11 2Z" fill="${glow}" opacity="${i%5===0?.37:.89}"/>`)}
    ${repeat(7, i => `<path d="M${818+i*15} ${311+i*8}l10 5v13l-10 -5Z" fill="${glow}" opacity=".68"/>`)}
    <circle cx="788" cy="331" r="7" fill="${glow}"/><circle cx="788" cy="331" r="27" fill="${glow}" opacity=".12"/>`
  const branches = `<path d="M1010 -15Q873 66 793 46T559 116 M992 25Q924 48 882 125T756 192 M805 47Q752 41 716 -6" stroke="${land}" stroke-width="12" fill="none"/>
    ${repeat(290, i => {
      const x = 510+rand()*550, y = (1000-x)*.17 + rand()*rand()*190 - 35
      return `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="${(1+rand()*9).toFixed(1)}" ry="${(1+rand()*4).toFixed(1)}" fill="${i%3===0?sky:glow}" opacity="${(.15+rand()*.69).toFixed(2)}" transform="rotate(${i%90} ${x.toFixed(1)} ${y.toFixed(1)})"/>`
    })}`
  const sea = `<rect y="342" width="1000" height="158" fill="url(#water)"/>${repeat(145, () => {
    const y=343+rand()*160, x=rand()*1000
    return `<path d="M${x.toFixed(1)} ${y.toFixed(1)}h${(3+rand()*(y-330)*.55).toFixed(1)}" stroke="${glow}" opacity="${(.07+rand()*.4).toFixed(2)}"/>`
  })}<path d="M660 366h119l-21 14h-80Z M715 297v64h-31Z M721 283v78h39Z" fill="${land}" stroke="${glow}" stroke-opacity=".55"/><path d="M811 438 923 374 1000 380V500H705Z" fill="${land}"/>`
  const city = repeat(40, i => {
    const x=i*27, y=277+rand()*131, w=11+rand()*20
    return `<path d="M${x} 500V${y}l${w/2} -13 ${w/2} 13V500Z" fill="${i%3===0?sky:land}"/><path d="M${x+w*.4} ${y+8}v${6+rand()*16}m0 13v12m0 9v4" stroke="${glow}" stroke-width="3" opacity="${.22+rand()*.65}"/>`
  })
  const forest = repeat(55, () => {
    const x=rand()*1000, y=280+rand()*245, h=24+rand()*104
    return `<path d="M${x} ${y-h}l${h*.25} ${h}h${-h*.5}Z" fill="${rand()>.27?land:sky}" opacity="${.4+rand()*.5}"/>`
  }) + `<path d="M689 419V335l41-31 41 31v84Z" fill="${glow}" opacity=".62"/><path d="M675 338l55-45 55 45m-55-37v120m-33-60h66m-66 25h66" fill="none" stroke="${land}" stroke-width="5"/>`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${portrait?'572 54 286 410':'0 0 1000 500'}" preserveAspectRatio="xMidYMid slice">
    <defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="${land}"/><stop offset=".58" stop-color="${sky}"/><stop offset="1" stop-color="${glow}"/></linearGradient>
    <linearGradient id="water" x2="0" y2="1"><stop stop-color="${sky}"/><stop offset="1" stop-color="${land}"/></linearGradient>
    <radialGradient id="halo"><stop stop-color="${glow}" stop-opacity=".56"/><stop offset="1" stop-color="${glow}" stop-opacity="0"/></radialGradient></defs>
    <rect width="1000" height="500" fill="url(#sky)"/><circle cx="${700+index%3*30}" cy="197" r="219" fill="url(#halo)"/>
    ${stars}<circle cx="${700+index%3*30}" cy="197" r="${scene==='city'?45:65}" fill="${glow}" opacity=".9"/>
    <path d="M312 230q213 17 502-22m-231 33q147 2 391-23m-466 31q185 7 364-12" fill="none" stroke="${glow}" stroke-width="2" stroke-opacity=".23"/>
    ${mountains}${{rail:train+branches,sea,city,forest}[scene]}${grain}</svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

const artwork = titles.map((_, i) => ({ wide: art(i), poster: art(i, true) }))
