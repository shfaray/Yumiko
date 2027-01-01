import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { IPC_CHANNELS } from '../../shared/channels'
import { DEFAULT_SETTINGS } from '../../shared/settings'
import { createSettingsStore } from '../settings'
import type { SourceClient } from '../source/client'
import { registerIpcHandlers } from './index'

const { handlers } = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => Promise<unknown>>()
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => Promise<unknown>) => {
      handlers.set(channel, handler)
    }
  }
}))

let workdir: string | null = null

beforeEach(() => {
  handlers.clear()
  workdir = mkdtempSync(join(tmpdir(), 'yumiko-ipc-'))
  const source = {
    home: vi.fn(),
    title: vi.fn(),
    episodes: vi.fn(),
    search: vi.fn(),
    genres: vi.fn()
  } as unknown as SourceClient
  const progress = { save: vi.fn(), get: vi.fn(), continueWatching: vi.fn() }
  const library = { list: vi.fn(), setStatus: vi.fn(), markWatchingIfPresent: vi.fn() }
  const history = { list: vi.fn(), remove: vi.fn() }
  const stream = { resolve: vi.fn(), dubQuality: vi.fn(), close: vi.fn(), finishPreparation: vi.fn(), dispose: vi.fn() }
  registerIpcHandlers({
    settings: createSettingsStore(join(workdir, 'settings.json')),
    source,
    progress,
    library,
    history,
    stream,
    downloads: { list: vi.fn(), options: vi.fn(), enqueue: vi.fn(), action: vi.fn(), playback: vi.fn() }
  })
})

afterEach(() => {
  if (workdir) {
    rmSync(workdir, { recursive: true, force: true })
    workdir = null
  }
})

function invoke(channel: string, ...args: unknown[]): Promise<unknown> {
  const handler = handlers.get(channel)
  if (!handler) {
    throw new Error(`handler is not registered: ${channel}`)
  }
  return handler({}, ...args)
}

describe('IPC', () => {
  it('settings.get возвращает дефолты', async () => {
    await expect(invoke(IPC_CHANNELS.settingsGet)).resolves.toEqual({ ok: true, data: DEFAULT_SETTINGS })
  })

  it('settings.set сохраняет патч и возвращает полный объект', async () => {
    const response = await invoke(IPC_CHANNELS.settingsSet, { theme: 'light' })

    expect(response).toEqual({ ok: true, data: { ...DEFAULT_SETTINGS, theme: 'light' } })
    await expect(invoke(IPC_CHANNELS.settingsGet)).resolves.toEqual(response)
  })

  it('невалидный аргумент — bad_request, а не падение', async () => {
    const response = await invoke(IPC_CHANNELS.settingsSet, { theme: 'neon' })

    expect(response).toMatchObject({ ok: false, error: { code: 'bad_request' } })
  })

  it('лишний аргумент у команды без аргументов — bad_request', async () => {
    const response = await invoke(IPC_CHANNELS.settingsGet, 'surprise')

    expect(response).toMatchObject({ ok: false, error: { code: 'bad_request' } })
  })
})
