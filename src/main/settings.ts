import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Settings, SettingsPatch } from '../shared/settings'
import { DEFAULT_SETTINGS, settingsPatchSchema, settingsSchema } from '../shared/settings'

export interface SettingsStore {
  get: () => Settings
  set: (patch: SettingsPatch) => Settings
}

/**
 * Настройки — JSON в userData. Читаются до открытия БД; неизвестные поля
 * отбрасываются, отсутствующие заполняются дефолтами, запись атомарная.
 */
export function createSettingsStore(filePath: string): SettingsStore {
  let current = readSettings(filePath)

  return {
    get: () => current,
    set: (patch) => {
      const parsedPatch = settingsPatchSchema.safeParse(patch)
      if (!parsedPatch.success) {
        throw new Error('invalid_settings_patch')
      }
      current = settingsSchema.parse({ ...current, ...parsedPatch.data, version: 1 })
      writeSettings(filePath, current)
      return current
    }
  }
}

export function readSettings(filePath: string): Settings {
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(filePath, 'utf8'))
  } catch {
    return { ...DEFAULT_SETTINGS }
  }

  const parsed = settingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...(raw as object) })
  return parsed.success ? parsed.data : { ...DEFAULT_SETTINGS }
}

export function writeSettings(filePath: string, settings: Settings): void {
  mkdirSync(dirname(filePath), { recursive: true })
  const tmpPath = `${filePath}.tmp`
  writeFileSync(tmpPath, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 })
  renameSync(tmpPath, filePath)
}
