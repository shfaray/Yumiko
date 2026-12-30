/** Ошибка формы ответа источника: main переводит её в код `source_changed`. */
export class SourceChangedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SourceChangedError'
  }
}
