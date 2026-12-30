import { z } from 'zod'

/** Версия контракта IPC. Ломающее изменение — новая версия и запись в ADR. */
export const IPC_SCHEMA_VERSION = 1

export const themeSchema = z.enum(['dark', 'light', 'system'])
export const qualitySchema = z.enum(['1080p', '720p', '480p'])
export const posterCacheLimitSchema = z.union([z.literal(500), z.literal(1000), z.literal(2000)])

export const settingsSchema = z.object({
  version: z.literal(1),
  theme: themeSchema,
  defaultQuality: qualitySchema,
  skipDownloadQualityPrompt: z.boolean(),
  autoSkipOpening: z.boolean(),
  autoplayNext: z.boolean(),
  posterCacheLimitMb: posterCacheLimitSchema
})

export type Settings = z.infer<typeof settingsSchema>
export type SettingsPatch = Partial<Omit<Settings, 'version'>>

export const settingsPatchSchema = settingsSchema
  .omit({ version: true })
  .partial()
  .strict()

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  theme: 'dark',
  defaultQuality: '720p',
  skipDownloadQualityPrompt: false,
  autoSkipOpening: false,
  autoplayNext: true,
  posterCacheLimitMb: 500
}
