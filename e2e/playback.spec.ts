import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, expect, test } from '@playwright/test'

test('нижняя панель, ручные переходы и восстановление позиции после перезапуска', async () => {
  test.setTimeout(60_000)
  const root = mkdtempSync(join(tmpdir(), 'yumiko-smoke-'))
  const profile = join(root, 'profile')
  const media = join(root, 'media')
  mkdirSync(profile)
  mkdirSync(media)
  const launch = () => _electron.launch({
    args: [resolve('e2e/launch.cjs')],
    env: { ...process.env, YUMIKO_SMOKE_PROFILE: profile, YUMIKO_SMOKE_MEDIA: media, YUMIKO_SMOKE_TRANSITIONS: '1' },
    chromiumSandbox: true
  })

  let application: Awaited<ReturnType<typeof launch>> | undefined
  try {
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=12',
      '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '20', '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      '-g', '24', '-sc_threshold', '0', '-c:a', 'aac', '-hls_time', '2', '-hls_playlist_type', 'vod', join(media, 'index.m3u8')])

    application = await launch()
    const page = await application.firstWindow()
    const playerWindow = await application.browserWindow(page)
    await playerWindow.evaluate((window) => window.setSize(900, 600))
    await page.getByRole('button', { name: 'Каталог', exact: true }).click()
    await page.getByRole('button', { name: /О моём перерождении в меч 2/ }).first().click()
    await page.getByRole('button', { name: 'Смотреть', exact: true }).first().click()
    const video = page.locator('video')
    await expect.poll(() => video.evaluate((element) => element.currentTime)).toBeGreaterThan(0.3)
    const controls = page.getByRole('group', { name: 'Управление воспроизведением' })
    const episodes = page.getByRole('button', { name: 'Список эпизодов' })
    const list = page.getByRole('group', { name: 'Список эпизодов' })
    const play = controls.getByRole('button', { name: 'Пауза' })
    const bounds = (await play.boundingBox())!
    expect(Math.abs(bounds.x + bounds.width / 2 - await page.evaluate(() => innerWidth / 2))).toBeLessThan(2)
    await expect(controls.getByRole('button', { name: 'Предыдущий эпизод' })).toHaveAccessibleDescription('Это первый эпизод')
    await controls.getByRole('button', { name: 'Полный экран', exact: true }).click()
    await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true)
    await episodes.click()
    await expect(list.getByRole('button', { name: /Эпизод 1/ })).toHaveAttribute('aria-current', 'true')
    await page.keyboard.press('Escape')
    await expect(list).toBeHidden()
    await expect(episodes).toBeFocused()
    await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true)
    await controls.getByRole('button', { name: 'Выйти из полного экрана' }).click()

    await episodes.click()
    await list.getByRole('button', { name: /Эпизод 1/ }).click()
    await expect(list).toBeHidden()
    await expect(episodes).toBeFocused()
    await episodes.click()
    await list.getByRole('button', { name: 'Эпизод 3' }).click()
    await expect(list.getByRole('alert')).toHaveText('Не удалось открыть эпизод')
    await expect(list.getByRole('button', { name: /Эпизод 1/ })).toHaveAttribute('aria-current', 'true')
    await list.getByRole('button', { name: 'Эпизод 2' }).click()
    await expect(list).toBeHidden()
    await expect(page.getByText(/^Эпизод 2 ·/)).toBeVisible()
    await expect.poll(() => video.evaluate((element) => element.currentTime)).toBeGreaterThan(0.3)
    await controls.getByRole('button', { name: 'Предыдущий эпизод' }).click()
    await expect(page.getByText(/^Эпизод 1 ·/)).toBeVisible()
    await expect(page.getByText(/Возобновлено с/)).toBeVisible()
    const settings = page.getByRole('button', { name: 'Настройки воспроизведения' })
    await settings.click()
    const speed = page.getByLabel('Скорость', { exact: true })
    await speed.selectOption('1.25')
    await expect.poll(() => video.evaluate((element) => element.playbackRate)).toBe(1.25)
    await speed.selectOption('1')
    await page.keyboard.press('Escape')
    await expect(settings).toBeFocused()
    await expect(speed).toBeHidden()
    await page.keyboard.press('Control+k')
    await expect(page.getByRole('dialog', { name: 'Быстрый поиск' })).toBeHidden()
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => video.evaluate((element) => element.currentTime)).toBeGreaterThan(5)
    await page.keyboard.press('k')
    await expect.poll(() => video.evaluate((element) => element.paused)).toBe(true)
    if (process.env.YUMIKO_CHECK_PIP === '1') {
      const pip = page.getByRole('button', { name: 'Картинка в картинке' })
      await pip.click()
      await expect.poll(() => page.evaluate(() => Boolean(document.pictureInPictureElement))).toBe(true)
      await expect(pip).toHaveAttribute('aria-pressed', 'true')
      await pip.click()
      await expect.poll(() => page.evaluate(() => Boolean(document.pictureInPictureElement))).toBe(false)
    }
    const position = await video.evaluate((element) => element.currentTime)
    await expect.poll(() => page.evaluate(async () => {
      const saved = await window.yumiko.progress.get(10468, 1)
      return saved.ok ? saved.data?.positionSeconds ?? 0 : 0
    })).toBeGreaterThan(4)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('heading', { name: 'О моём перерождении в меч 2', exact: true })).toBeVisible()
    await page.getByRole('button', { name: /Назад/ }).click()
    await expect(page.getByRole('heading', { name: 'Каталог', exact: true })).toBeVisible()
    await application.close()

    application = await launch()
    const restarted = await application.firstWindow()
    const row = restarted.locator('section').filter({ has: restarted.getByRole('heading', { name: 'Продолжить смотреть' }) })
    await row.getByRole('button', { name: /О моём перерождении в меч 2/ }).click()
    await restarted.getByRole('button', { name: 'Продолжить', exact: true }).click()
    await expect(restarted.getByText(/Возобновлено с/)).toBeVisible()
    await expect.poll(() => restarted.locator('video').evaluate((element) => element.currentTime)).toBeGreaterThan(position - 1)

    await restarted.keyboard.press('Escape')
    await restarted.getByRole('button', { name: 'История просмотра', exact: true }).click()
    const history = restarted.getByRole('listitem').filter({ hasText: 'О моём перерождении в меч 2' }).filter({ hasText: 'Эпизод 1' })
    await history.getByRole('button', { name: 'Продолжить', exact: true }).click()
    await expect(restarted.getByText(/Возобновлено с/)).toBeVisible()
    await expect.poll(() => restarted.locator('video').evaluate((element) => element.currentTime)).toBeGreaterThan(position - 1)
    await restarted.keyboard.press('Escape')
    await expect(restarted.getByRole('heading', { name: 'История просмотра' })).toBeVisible()
  } finally {
    await application?.close()
    rmSync(root, { recursive: true, force: true })
  }
})
