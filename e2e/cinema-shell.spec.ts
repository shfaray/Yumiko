import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, expect, test } from '@playwright/test'

for (const [width, height] of [[900, 600], [1280, 800]] as const) {
  test(`каркас, поиск и оформление Cinema при ${width}×${height}`, async () => {
    const profile = mkdtempSync(join(tmpdir(), 'yumiko-cinema-'))
    let application: Awaited<ReturnType<typeof _electron.launch>> | undefined
    try {
      execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=64x96:rate=1',
        '-frames:v', '1', '-threads', '1', join(profile, 'poster.jpg')])
      application = await _electron.launch({ args: [resolve('e2e/launch.cjs')], chromiumSandbox: true,
        env: { ...process.env, YUMIKO_SMOKE_PROFILE: profile, YUMIKO_SMOKE_MEDIA: profile, YUMIKO_PERF: '1' } })
      const page = await application.firstWindow()
      const window = await application.browserWindow(page)
      await window.evaluate((window, size) => window.setSize(...size), [width, height] as const)
      await expect.poll(() => window.evaluate((window) => window.getSize())).toEqual([width, height])

      const nav = page.getByRole('navigation', { name: 'Разделы' })
      const section = (name: string) => nav.getByRole('button', { name, exact: true })
      const hero = page.getByRole('group', { name: 'Тайтлы на главной' })
      const pick = hero.getByRole('button', { name: /Рубеж Шангри-Ла/ })
      await pick.click()
      await expect(pick).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByRole('heading', { name: /Рубеж Шангри-Ла/ })).toBeVisible()
      for (const label of ['Главная', 'Библиотека', 'История просмотра', 'Загрузки', 'Настройки', 'Каталог']) {
        await section(label).focus()
        await expect(section(label).getByText(label, { exact: true })).toBeVisible()
        await page.keyboard.press('Enter')
        await expect(section(label)).toHaveAttribute('aria-current', 'page')
      }
      await expect(page.locator('.cinema-rail')).toHaveCSS('width', '62px')
      const catalogSearch = page.getByRole('textbox', { name: 'Поиск в каталоге' })
      await catalogSearch.focus()
      await page.keyboard.press('Control+k')
      const quickSearch = page.getByRole('combobox', { name: 'Название тайтла' })
      const firstResult = page.getByRole('listbox', { name: 'Результаты поиска' }).getByRole('option').first()
      await expect(quickSearch).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(catalogSearch).toBeFocused()

      await page.keyboard.press('Control+k')
      await quickSearch.fill('Замер тайтла')
      await expect(firstResult).toBeVisible()
      await quickSearch.press('Enter')
      await expect(catalogSearch).toHaveValue('Замер тайтла')
      const filter = page.getByRole('button', { name: 'Онгоинг', exact: true })
      await filter.click()
      const card = page.getByRole('button', { name: /Замер тайтла 001/ })
      const scroller = page.locator('.cinema-screen:visible > div').first()
      await expect(card).toBeVisible()
      await scroller.evaluate((element) => { element.scrollTop = 135 })
      await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBe(135)

      await page.keyboard.press('Control+k')
      await quickSearch.fill('Замер тайтла')
      await expect(firstResult).toBeVisible()
      await quickSearch.press('ArrowDown')
      await expect(firstResult).toHaveAttribute('aria-selected', 'true')
      await quickSearch.press('Enter')
      await expect(page.getByRole('heading', { name: 'Замер тайтла 001', exact: true })).toBeVisible()
      await page.getByRole('button', { name: /Назад/ }).click()
      await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBe(135)
      await expect(catalogSearch).toHaveValue('Замер тайтла')
      await expect(filter).toHaveAttribute('aria-pressed', 'true')

      await section('Настройки').click()
      const theme = page.getByLabel('Тема', { exact: true })
      const quality = page.getByLabel('Качество по умолчанию')
      const desk = page.locator('.cinema-desk')
      await quality.selectOption('480p')
      await theme.selectOption('light')
      await expect(desk).toHaveCSS('background-color', 'rgb(247, 243, 248)')
      await theme.selectOption('system')
      await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
      await expect(desk).toHaveCSS('background-color', 'rgb(17, 16, 23)')
      const animation = page.getByRole('switch', { name: 'Анимации' })
      await expect(animation).toHaveCSS('transition-property', 'none')
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      await animation.click()
      await expect(animation).toHaveCSS('transition-property', 'none')
      await page.getByRole('switch', { name: 'Градиенты' }).click()
      await expect(desk).toHaveCSS('background-image', 'none')
      await page.getByLabel('Плотность карточек').selectOption('compact')
      await expect(page.locator('.cinema-preview-cards span:visible')).toHaveCount(4)
      await page.getByLabel('Цвет акцента').fill('#141414')
      await page.getByRole('button', { name: 'Применить' }).click()
      await expect(page.locator('.cinema-preview .cinema-accent')).toHaveCSS('color', 'rgb(255, 255, 255)')
      await page.getByRole('button', { name: 'Сбросить оформление' }).click()
      await expect(theme).toHaveValue('dark')
      await expect(quality).toHaveValue('480p')
      await expect(page.locator('.cinema-preview-cards span:visible')).toHaveCount(3)
    } finally {
      await application?.close()
      rmSync(profile, { recursive: true, force: true })
    }
  })
}
