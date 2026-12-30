import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { _electron, expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

function percentile(samples: number[], fraction: number): number {
  const ordered = samples.toSorted((a, b) => a - b)
  return Math.round(ordered[Math.ceil(ordered.length * fraction) - 1]! * 100) / 100
}

async function transition(page: Page, action: Locator, ready: Locator): Promise<number> {
  await action.evaluate((element) => {
    performance.clearMarks('perf-click')
    element.addEventListener('click', () => performance.mark('perf-click'), { once: true, capture: true })
  })
  await action.click()
  await ready.waitFor()
  return page.evaluate(async () => {
    await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
    return performance.now() - performance.getEntriesByName('perf-click')[0]!.startTime
  })
}

async function catalogTransition(page: Page, action: Locator): Promise<number> {
  await action.evaluate((element) => {
    element.addEventListener('click', () => {
      performance.mark('catalog-click')
      const observer = new MutationObserver(() => {
        const card = Array.from(document.querySelectorAll('button')).find((button) =>
          button.textContent.includes('Замер тайтла 001'))
        if (!card) return
        observer.disconnect()
        requestAnimationFrame(() => requestAnimationFrame(() => {
          performance.measure('catalog-transition', 'catalog-click')
        }))
      })
      observer.observe(document.body, { childList: true, subtree: true })
    }, { once: true, capture: true })
  })
  await action.click()
  await page.waitForFunction(() => performance.getEntriesByName('catalog-transition').length > 0)
  return page.evaluate(() => performance.getEntriesByName('catalog-transition')[0]!.duration)
}

test('сравнительный замер каталога, переходов и локального эпизода', async () => {
  test.skip(process.env.YUMIKO_PERF !== '1', 'Отдельный запуск: npm run perf:baseline')
  test.setTimeout(150_000)
  const root = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), 'yumiko-perf-'))
  const profile = join(root, 'profile')
  const media = join(root, 'media')
  mkdirSync(profile)
  mkdirSync(media)
  const downloads = join(profile, 'downloads')
  mkdirSync(downloads)
  const downloadId = '00000000-0000-4000-8000-000000000001'
  const videoPath = join(downloads, `${downloadId}.mp4`)
  const launch = () => _electron.launch({ args: [resolve('e2e/launch.cjs')], chromiumSandbox: true,
    env: { ...process.env, YUMIKO_SMOKE_PROFILE: profile, YUMIKO_SMOKE_MEDIA: media, YUMIKO_PERF: '1' } })

  let application: Awaited<ReturnType<typeof _electron.launch>> | undefined
  try {
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x480:rate=1',
      '-frames:v', '1', '-threads', '1', join(media, 'poster.jpg')])
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1920x1080:rate=30',
      '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '20', '-c:v', 'libx264', '-preset', 'ultrafast',
      '-profile:v', 'high', '-level:v', '4.0', '-threads', '4', '-pix_fmt', 'yuv420p', '-g', '60',
      '-sc_threshold', '0', '-c:a', 'aac', '-movflags', '+faststart', videoPath])

    // Приложение выполняет свои миграции. Готовая загрузка — часть фикстуры, её создание не входит в замер.
    application = await launch()
    await application.firstWindow()
    await application.close()
    application = undefined
    const db = new DatabaseSync(join(profile, 'yumiko.db'))
    try {
      const size = statSync(videoPath).size
      db.prepare(`INSERT INTO downloads (id, title_id, episode_number, dub, player_id, quality, title, state,
        bytes_done, bytes_total, created_at, updated_at) VALUES (?, 10468, 1, 'AniLiberty', 3, '1080p',
        'Замер тайтла 001', 'done', ?, ?, 0, 0)`).run(downloadId, size, size)
    } finally {
      db.close()
    }
    application = await launch()
    const page = await application.firstWindow()
    const section = (name: string) => page.getByRole('navigation').getByRole('button', { name, exact: true })
    const card = (id: number) => page.getByRole('button', { name: new RegExp(`Замер тайтла ${String(id).padStart(3, '0')}`) })
    const heading = (name: string) => page.getByRole('heading', { name, exact: true })
    const catalog = section('Каталог')
    // Начинаем переход после загрузки главной, чтобы не измерять запуск окна.
    await page.getByRole('heading', { name: 'Популярное', exact: true })
      .locator('..').getByRole('button', { name: /Замер тайтла 001/ }).waitFor()
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
    const transitions = [await catalogTransition(page, catalog)]
    await expect.poll(() => card(1).locator('img').evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBe(320)

    for (let i = 30; i < 500; i += 30) {
      await card(i).scrollIntoViewIfNeeded()
      await expect(card(i + 1)).toBeVisible()
    }
    await card(500).scrollIntoViewIfNeeded()

    const frames = await card(500).evaluate(async (element) => {
      let scroller = element.parentElement
      while (scroller && !['auto', 'scroll'].includes(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement
      if (!scroller || scroller.scrollHeight <= scroller.clientHeight) throw new Error('Прокрутка каталога не найдена')
      const target = scroller
      const samples: number[] = []
      const range = target.scrollHeight - target.clientHeight
      let last = await new Promise<number>((done) => requestAnimationFrame(done))
      const start = last
      while (last - start < 6000) {
        const now = await new Promise<number>((done) => requestAnimationFrame(done))
        const phase = Math.min((now - start) / 3000, 2)
        target.scrollTop = range * Math.abs(1 - phase)
        samples.push(now - last)
        last = now
      }
      return samples
    })

    const memory = await application.evaluate(async ({ app }) => {
      const renderer = app.getAppMetrics().find((entry) => entry.type === 'Tab')
      if (!renderer) throw new Error('Процесс рендерера не найден')
      return renderer.memory.workingSetSize
    })

    transitions.push(await transition(page, card(1), heading('Замер тайтла 001')))
    transitions.push(await transition(page, section('Загрузки'), heading('Загрузки')))
    const ready = page.getByRole('button', { name: /^Готово (?:· )?1$/ })
    await ready.click()

    const video = page.locator('video')
    await page.evaluate(() => {
      document.addEventListener('playing', (event) => {
        const video = event.target
        if (video instanceof HTMLVideoElement) video.requestVideoFrameCallback(() => performance.mark('perf-first-frame'))
      }, { once: true, capture: true })
    })
    const play = page.getByRole('button', { name: 'Смотреть', exact: true })
    await transition(page, play, video)
    await expect.poll(() => video.evaluate((element) => element.currentTime)).toBeGreaterThan(1)
    const playback = await video.evaluate(async (element) => {
      const before = element.getVideoPlaybackQuality()
      await new Promise<void>((done) => setTimeout(done, 8000))
      const after = element.getVideoPlaybackQuality()
      const totalFrames = after.totalVideoFrames - before.totalVideoFrames
      return { width: element.videoWidth, height: element.videoHeight, totalFrames,
        droppedFrames: after.droppedVideoFrames - before.droppedVideoFrames,
        firstFrameMs: performance.getEntriesByName('perf-first-frame')[0]!.startTime -
          performance.getEntriesByName('perf-click')[0]!.startTime }
    })
    expect(playback).toMatchObject({ width: 1920, height: 1080 })
    expect(playback.totalFrames).toBeGreaterThan(180)
    console.log(JSON.stringify({
      viewport: await page.evaluate(() => ({ width: innerWidth, height: innerHeight, devicePixelRatio })),
      catalogTitles: 500, scrollFrames: frames.length, scrollFrameP95Ms: percentile(frames, .95),
      transitionMs: transitions.map(Math.round), rendererWorkingSetMiB: Math.round(memory / 1024),
      ...playback, droppedPercent: 100 * playback.droppedFrames / playback.totalFrames
    }, null, 2))
  } finally {
    await application?.close()
    rmSync(root, { recursive: true, force: true })
  }
})
