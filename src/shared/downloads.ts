import { z } from 'zod'
import { appErrorCodeSchema } from './errors'
import { qualitySchema } from './settings'

export const downloadIdSchema = z.uuid()
export const downloadTargetSchema = z.object({
  titleId: z.number().int().positive(),
  episodeNumber: z.number().positive(),
  dub: z.string().min(1).max(200),
  playerId: z.number().int().positive().optional()
}).strict()
export const downloadArgsSchema = downloadTargetSchema.extend({ quality: qualitySchema })
export const downloadStateSchema = z.enum(['queued', 'running', 'paused', 'done', 'failed'])
export const downloadEntrySchema = downloadArgsSchema.extend({
  id: downloadIdSchema,
  title: z.string(),
  poster: z.string().nullable(),
  state: downloadStateSchema,
  bytesDone: z.number().nonnegative(),
  bytesTotal: z.number().nonnegative().nullable(),
  segmentsDone: z.number().int().nonnegative(),
  segmentsTotal: z.number().int().nonnegative(),
  bytesPerSecond: z.number().nonnegative().nullable(),
  errorCode: appErrorCodeSchema.nullable(),
  createdAt: z.number().int()
})
export const downloadListSchema = z.object({
  entries: z.array(downloadEntrySchema),
  freeBytes: z.number().nonnegative().nullable(),
  offline: z.boolean()
})
export const downloadActionSchema = z.enum(['pause', 'resume', 'remove', 'reveal'])
export const downloadOptionsSchema = z.array(z.object({ quality: qualitySchema, bytes: z.number().nonnegative().nullable() }))

export type DownloadTarget = z.infer<typeof downloadTargetSchema>
export type DownloadArgs = z.infer<typeof downloadArgsSchema>
export type DownloadEntry = z.infer<typeof downloadEntrySchema>
export type DownloadList = z.infer<typeof downloadListSchema>
export type DownloadAction = z.infer<typeof downloadActionSchema>
export type DownloadOptions = z.infer<typeof downloadOptionsSchema>
export type DownloadQuality = DownloadArgs['quality']
