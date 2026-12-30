import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createDownloadHandler } from './download-protocol'

const id = 'abc12345-0000-4000-8000-000000000000'
const url = `yumi-media://download/${id}`
let root: string

beforeEach(async () => { root = await mkdtemp(join(tmpdir(), 'yumiko-media-')) })
afterEach(async () => { await rm(root, { recursive: true, force: true }) })

function handlerFor(path: string) {
  return createDownloadHandler((requested) => requested === id ? path : null)
}

describe('локальное воспроизведение загрузки', () => {
  it('отдаёт только запрошенные байты и сообщает границы файла', async () => {
    const path = join(root, 'episode.mp4')
    await writeFile(path, '0123456789')
    const handler = handlerFor(path)
    const seek = await handler(new Request(url, { headers: { range: 'bytes=3-6' } }))
    expect(seek.status).toBe(206)
    expect(seek.headers.get('content-range')).toBe('bytes 3-6/10')
    expect(await seek.text()).toBe('3456')

    const pastEnd = await handler(new Request(url, { headers: { range: 'bytes=10-' } }))
    expect(pastEnd.status).toBe(416)
    expect(pastEnd.headers.get('content-range')).toBe('bytes */10')
  })

  it('не отдаёт неизвестный идентификатор или символическую ссылку', async () => {
    const path = join(root, 'redirect.mp4')
    const target = join(root, 'private.txt')
    await writeFile(target, 'private')
    await symlink(target, path)
    const handler = handlerFor(path)
    expect((await handler(new Request(`${url}-unknown`))).status).toBe(404)
    expect((await handler(new Request(url))).status).toBe(404)
  })
})
