import { sqliteTable, text } from 'drizzle-orm/sqlite-core'

/**
 * Служебные пары ключ-значение. Нужны этапу 1 как первая миграция и место
 * для отметок состояния БД; доменные таблицы появляются этапами 2–3.
 */
export const appMeta = sqliteTable('app_meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull()
})
