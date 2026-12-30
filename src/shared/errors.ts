/**
 * Машинные коды ошибок домена. Рендерер переводит код в текст и действие,
 * main никогда не отдаёт наружу текст внешнего API.
 */
export const APP_ERROR_CODES = [
  'source_unavailable',
  'source_changed',
  'stream_expired',
  'stream_unsupported',
  'not_found',
  'bad_request',
  'offline',
  'storage_failed',
  'unknown'
] as const

export type AppErrorCode = (typeof APP_ERROR_CODES)[number]

export interface AppError {
  code: AppErrorCode
  message: string
}
