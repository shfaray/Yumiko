import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron, expect, test } from '@playwright/test'

test('Cinema: библиотечный статус, очередь и просмотр загрузки без сети', async () => {
  test.setTimeout(60_000)
  const profile = mkdtempSync(join(tmpdir(), 'yumiko-collections-'))
  let application: Awaited<ReturnType<typeof _electron.launch>> | undefined
  try {
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=12',
      '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '20', '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      '-g', '24', '-sc_threshold', '0', '-c:a', 'aac', '-hls_time', '2', '-hls_playlist_type', 'vod', join(profile, 'index.m3u8')])

    application = await _electron.launch({ args: [resolve('e2e/launch.cjs')], chromiumSandbox: true, env: {
      ...process.env, YUMIKO_SMOKE_PROFILE: profile, YUMIKO_SMOKE_MEDIA: profile,
      YUMIKO_SMOKE_DOWNLOADS: '1', YUMIKO_SMOKE_TRANSITIONS: '1'
    } })
    const page = await application.firstWindow()
    const window = await application.browserWindow(page)
    await window.evaluate((window) => window.setSize(900, 600))
    const setOffline = (value: boolean) => application!.evaluate((_electron, offline) => {
      Reflect.set(globalThis, 'yumikoTestOffline', offline)
    }, value)
    const nav = page.getByRole('navigation', { name: 'Разделы' })
    const go = (name: string) => nav.getByRole('button', { name, exact: true }).click()
    const title = 'О моём перерождении в меч 2'
    await go('Каталог')
    await page.getByRole('button', { name: new RegExp(title) }).first().click()
    await page.getByRole('button', { name: '+ В библиотеку', exact: true }).click()
    await page.getByRole('button', { name: 'В планах', exact: true }).click()
    await go('Библиотека')
    await page.getByRole('button', { name: 'В планах 1' }).click()
    const actions = page.getByRole('button', { name: `Действия: ${title}`, exact: true })
    await actions.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('button', { name: 'Смотрю', exact: true })).toBeInViewport()
    await page.keyboard.press('Escape')
    await expect(actions).toBeFocused()
    await actions.click()
    await page.getByRole('button', { name: 'Смотрю', exact: true }).click()
    await page.getByRole('button', { name: 'Смотрю 1' }).click()
    await actions.click()
    await page.getByRole('button', { name: 'Убрать из библиотеки' }).click()
    const confirm = page.getByRole('dialog', { name: 'Убрать тайтл из библиотеки?' })
    await expect(confirm.getByRole('button', { name: 'Отмена' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(confirm).toBeHidden()
    await expect(actions).toBeFocused()
    await page.getByRole('button', { name: new RegExp(title) }).first().click()
    await page.getByRole('button', { name: 'В библиотеке: Смотрю' }).waitFor()

    const download = page.getByRole('button', { name: 'Скачать', exact: true }).first()
    await download.click()
    const quality = page.getByRole('dialog', { name: 'Скачать эпизод 1' })
    await expect(quality.getByLabel('Качество')).toHaveValue('720p')
    await expect(quality.getByRole('option', { name: /720p · .*МБ/ })).toHaveCount(1)
    await quality.getByLabel('Больше не спрашивать').check()
    await setOffline(true)
    await quality.getByRole('button', { name: 'Скачать', exact: true }).click()
    await expect(quality).toBeHidden()
    expect(await page.evaluate(async () => {
      const settings = await window.yumiko.settings.get()
      return settings.ok && settings.data.skipDownloadQualityPrompt
    })).toBe(true)
    await go('Загрузки')
    await expect(page.getByRole('status')).toContainText('Нет сети')
    await expect(page.getByText('В очереди: 1')).toBeVisible()
    await page.getByRole('button', { name: 'Убрать из очереди' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Отмена' }).click()
    await expect(page.getByText('В очереди: 1')).toBeVisible()
    await setOffline(false)
    await page.getByRole('button', { name: 'Готово 1' }).click({ timeout: 15_000 })
    await page.evaluate(async () => {
      const downloads = await window.yumiko.downloads.list()
      if (!downloads.ok || !downloads.data.entries[0]) throw new Error('Нет готовой загрузки')
      const { titleId, dub, playerId, quality } = downloads.data.entries[0]
      const queued = await window.yumiko.downloads.enqueue({ titleId, episodeNumber: 4, dub, playerId, quality })
      if (!queued.ok) throw new Error(queued.error.message)
    })
    await page.getByRole('button', { name: 'Готово 2' }).click({ timeout: 15_000 })
    await setOffline(true)
    await expect(page.getByRole('status')).toContainText('Нет сети')
    await page.getByRole('listitem').filter({ hasText: 'Эпизод 1' }).getByRole('button', { name: 'Смотреть', exact: true }).click()
    const video = page.locator('video')
    await expect.poll(() => video.evaluate((video) => video.currentTime)).toBeGreaterThan(0.3)
    expect(await video.evaluate((video) => video.currentSrc)).toMatch(/^yumi-media:/)
    const next = page.getByRole('button', { name: 'Следующий эпизод', exact: true })
    await expect(next).toHaveAccessibleDescription('Эпизод не загружен')
    await page.getByRole('button', { name: 'Список эпизодов', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Эпизод 2 Эпизод не загружен' })).toBeDisabled()
    await page.getByRole('button', { name: 'Эпизод 4 Загружен' }).click()
    await expect(page.getByText(/^Эпизод 4 ·/)).toBeVisible()
    await expect.poll(() => video.evaluate((video) => video.currentTime)).toBeGreaterThan(0.3)
    await page.getByRole('slider', { name: 'Позиция просмотра' }).click()
    await expect.poll(() => video.evaluate((video) => video.currentTime)).toBeGreaterThan(5)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: 'Готово 2' })).toHaveAttribute('aria-pressed', 'true')
  } finally {
    await application?.close()
    rmSync(profile, { recursive: true, force: true })
  }
})
