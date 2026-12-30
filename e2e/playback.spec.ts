import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, expect, test } from '@playwright/test'

test('позиция просмотра переживает перезапуск приложения', async () => {
  test.setTimeout(60_000)
  const root = mkdtempSync(join(tmpdir(), 'yumiko-smoke-'))
  const profile = join(root, 'profile')
  const media = join(root, 'media')
  mkdirSync(profile)
  mkdirSync(media)
  const launch = () => _electron.launch({
    args: [resolve('e2e/launch.cjs')],
    env: { ...process.env, YUMIKO_SMOKE_PROFILE: profile, YUMIKO_SMOKE_MEDIA: media },
    chromiumSandbox: true
  })

  let application: Awaited<ReturnType<typeof launch>> | undefined
  try {
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=12',
      '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '20', '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      '-g', '24', '-sc_threshold', '0', '-c:a', 'aac', '-hls_time', '2', '-hls_playlist_type', 'vod', join(media, 'index.m3u8')])

    application = await launch()
    const page = await application.firstWindow()
    await page.getByRole('button', { name: 'Каталог', exact: true }).click()
    await page.getByRole('button', { name: /О моём перерождении в меч 2/ }).first().click()
    await page.getByRole('button', { name: 'Смотреть', exact: true }).first().click()
    const video = page.locator('video')
    await expect.poll(() => video.evaluate((element) => element.currentTime)).toBeGreaterThan(0.3)
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => video.evaluate((element) => element.currentTime)).toBeGreaterThan(5)
    await page.keyboard.press('k')
    await expect.poll(() => video.evaluate((element) => element.paused)).toBe(true)
    if (process.env.YUMIKO_CHECK_PIP === '1') {
      const pip = page.getByRole('button', { name: 'Картинка в картинке' })
      await pip.click()
      await expect.poll(() => page.evaluate(() => Boolean(document.pictureInPictureElement))).toBe(true)
      await pip.click()
      await expect.poll(() => page.evaluate(() => Boolean(document.pictureInPictureElement))).toBe(false)
    }
    const position = await video.evaluate((element) => element.currentTime)
    await expect.poll(() => page.evaluate(async () => {
      const saved = await window.yumiko.progress.get(10468, 1)
      return saved.ok ? saved.data?.positionSeconds ?? 0 : 0
    })).toBeGreaterThan(4)
    await application.close()

    application = await launch()
    const restarted = await application.firstWindow()
    const row = restarted.locator('section').filter({ has: restarted.getByRole('heading', { name: 'Продолжить смотреть' }) })
    await row.getByRole('button', { name: /О моём перерождении в меч 2/ }).click()
    await restarted.getByRole('button', { name: 'Продолжить', exact: true }).click()
    await expect(restarted.getByText(/Возобновлено с/)).toBeVisible()
    await expect.poll(() => restarted.locator('video').evaluate((element) => element.currentTime)).toBeGreaterThan(position - 1)
  } finally {
    await application?.close()
    rmSync(root, { recursive: true, force: true })
  }
})
