import type { AppError, AppErrorCode } from '../shared/errors'

/** Ошибка домена, которую main переводит в код контракта. */
export class AppFailure extends Error {
  constructor(
    readonly code: AppErrorCode,
    message: string
  ) {
    super(message)
    this.name = 'AppFailure'
  }
}

export function toAppError(error: unknown): AppError {
  if (error instanceof AppFailure) {
    return { code: error.code, message: error.message }
  }
  return { code: 'unknown', message: 'Не удалось выполнить команду' }
}
