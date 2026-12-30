import type { AppErrorCode } from '../../shared/errors'
import type { IpcResult } from '../../shared/ipc'

export class ApiError extends Error {
  constructor(
    readonly code: AppErrorCode,
    message: string
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

/** Разворачивает `{ ok, data | error }` в значение или исключение. */
export async function apiCall<T>(promise: Promise<IpcResult<T>>): Promise<T> {
  const result = await promise
  if (!result.ok) {
    throw new ApiError(result.error.code, result.error.message)
  }
  return result.data
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message
  }
  return error instanceof Error ? error.message : 'Не удалось загрузить данные'
}
