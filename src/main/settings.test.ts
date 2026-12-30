import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../shared/settings'
import { createSettingsStore, readSettings, writeSettings } from './settings'

let workdir: string | null = null

function tempSettingsPath(): string {
  workdir = mkdtempSync(join(tmpdir(), 'yumiko-settings-'))
  return join(workdir, 'settings.json')
}

afterEach(() => {
  if (workdir) {
    rmSync(workdir, { recursive: true, force: true })
    workdir = null
  }
})

describe('настройки', () => {
  it('возвращает дефолты, если файла нет', () => {
    expect(readSettings(tempSettingsPath())).toEqual(DEFAULT_SETTINGS)
  })

  it('отбрасывает неизвестные поля и заполняет отсутствующие', () => {
    const path = tempSettingsPath()
    writeSettings(path, { ...DEFAULT_SETTINGS, theme: 'light' })

    const raw = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
    expect(raw.theme).toBe('light')

    const partialPath = join(workdir as string, 'partial.json')
    writeFileSync(partialPath, JSON.stringify({ theme: 'light', junk: true }))
    expect(readSettings(partialPath)).toEqual({ ...DEFAULT_SETTINGS, theme: 'light' })
  })

  it('сливает патч и сохраняет результат на диск', () => {
    const path = tempSettingsPath()
    const store = createSettingsStore(path)

    const updated = store.set({ defaultQuality: '1080p', autoSkipOpening: true })

    expect(updated).toEqual({ ...DEFAULT_SETTINGS, defaultQuality: '1080p', autoSkipOpening: true })
    expect(readSettings(path)).toEqual(updated)
    expect(createSettingsStore(path).get()).toEqual(updated)
  })

  it('отклоняет невалидный патч, не трогая файл', () => {
    const path = tempSettingsPath()
    const store = createSettingsStore(path)
    store.set({ theme: 'light' })

    expect(() => store.set({ theme: 'neon' as never })).toThrow('invalid_settings_patch')
    expect(store.get().theme).toBe('light')
  })
})
