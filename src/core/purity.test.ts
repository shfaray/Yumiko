import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const CORE_DIR = join(import.meta.dirname)
const FORBIDDEN = /from\s+['"](electron|node:[^'"]+|\.\.\/main\/|\.\.\/renderer\/|\.\.\/preload\/)/

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) {
      return sourceFiles(path)
    }
    return path.endsWith('.ts') && !path.endsWith('.test.ts') ? [path] : []
  })
}

describe('чистота core', () => {
  it('не импортирует electron, node:* и соседние слои', () => {
    const violations = sourceFiles(CORE_DIR).filter((file) => FORBIDDEN.test(readFileSync(file, 'utf8')))
    expect(violations).toEqual([])
  })
})
