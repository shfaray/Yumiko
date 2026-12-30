import { z } from 'zod'

/** Версия контракта IPC. Ломающее изменение — новая версия и запись в ADR. */
export const IPC_SCHEMA_VERSION = 1

export const themeSchema = z.enum(['dark', 'light', 'system'])
export const qualitySchema = z.enum(['1080p', '720p', '480p'])
export const posterCacheLimitSchema = z.union([z.literal(500), z.literal(1000), z.literal(2000)])

const appearanceSchema = z.object({
  theme: themeSchema,
  accent: z.string().regex(/^#[a-fA-F0-9]{6}$/),
  gradients: z.boolean(),
  animations: z.boolean(),
  cardDensity: z.enum(['normal', 'compact'])
})

export const settingsSchema = z.object({
  version: z.literal(1),
  defaultQuality: qualitySchema,
  skipDownloadQualityPrompt: z.boolean(),
  autoSkipOpening: z.boolean(),
  autoplayNext: z.boolean(),
  posterCacheLimitMb: posterCacheLimitSchema
}).extend(appearanceSchema.shape)

export type Settings = z.infer<typeof settingsSchema>
export type SettingsPatch = Partial<Omit<Settings, 'version'>>

export const settingsPatchSchema = settingsSchema
  .omit({ version: true })
  .partial()
  .strict()

export const DEFAULT_APPEARANCE = {
  theme: 'dark',
  accent: '#f3a9bb',
  gradients: true,
  animations: true,
  cardDensity: 'normal'
} satisfies z.infer<typeof appearanceSchema>

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  ...DEFAULT_APPEARANCE,
  defaultQuality: '720p',
  skipDownloadQualityPrompt: false,
  autoSkipOpening: false,
  autoplayNext: true,
  posterCacheLimitMb: 500
}
