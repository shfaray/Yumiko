import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app, BrowserWindow, dialog, Menu, net, protocol, session, shell } from 'electron'
import { openDatabase, type DatabaseHandle } from './db'
import { createHistoryRepository } from './db/history'
import { createLibraryRepository } from './db/library'
import { createProgressRepository } from './db/progress'
import { registerIpcHandlers, broadcastCacheUpdated } from './ipc'
import { createSettingsStore } from './settings'
import { createJsonCache } from './source/cache'
import { createSourceClient } from './source/client'
import { fetchBinary, fetchJson } from './source/http'
import { createPosterCache } from './source/posters'
import { createTitlesRepository } from './source/titles'
import { registerPosterProtocol, registerPosterScheme } from './media/posters'
import { electronStreamFetch } from './media/http'
import { createStreamService, type StreamService } from './media/service'
import { createDownloads, type DownloadsService } from './media/downloads'
import { createDownloadHandler, DOWNLOAD_SCHEME } from './media/download-protocol'
import { IPC_EVENTS } from '../shared/channels'

registerPosterScheme()

let mainWindow: BrowserWindow | null = null
let database: DatabaseHandle | null = null
let streamService: StreamService | null = null
let downloadsService: DownloadsService | null = null

app.setName('Yumiko')

const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  app.quit()
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#09090b',
    title: 'Yumiko',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  const rendererUrl = process.env.ELECTRON_RENDERER_URL
  if (rendererUrl) {
    void mainWindow.loadURL(rendererUrl)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function applyContentSecurityPolicy(): void {
  if (!app.isPackaged) {
    return
  }
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https: yumi-poster:; font-src 'self' data:; media-src 'self' blob: yumi-media: http://127.0.0.1:*; connect-src 'self' http://127.0.0.1:*"
        ]
      }
    })
  })
}

function migrationsFolder(): string {
  const candidates = [
    app.isPackaged ? join(process.resourcesPath, 'drizzle') : null,
    join(app.getAppPath(), 'drizzle'),
    join(process.cwd(), 'drizzle'),
    join(__dirname, '../../drizzle')
  ].filter((candidate): candidate is string => candidate !== null)

  const found = candidates.find((candidate) => existsSync(join(candidate, 'meta', '_journal.json')))
  if (!found) {
    throw new Error(`Migrations folder not found: ${candidates.join(', ')}`)
  }
  return found
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) {
      mainWindow.restore()
    }
    mainWindow.focus()
  }
})

void app.whenReady().then(() => {
  Menu.setApplicationMenu(null)
  applyContentSecurityPolicy()

  try {
    const userData = app.getPath('userData')
    const settings = createSettingsStore(join(userData, 'settings.json'))
    database = openDatabase({
      filePath: join(userData, 'yumiko.db'),
      migrationsFolder: migrationsFolder()
    })

    const cache = createJsonCache(database.db)
    const titles = createTitlesRepository(database.db)
    const library = createLibraryRepository(database.db)
    const progress = createProgressRepository(database.db, { onEpisodeStarted: library.markWatchingIfPresent })
    const history = createHistoryRepository(database.db)
    const source = createSourceClient({
      cache,
      fetchJson,
      onUpdated: broadcastCacheUpdated,
      saveTitle: titles.save
    })
    const posterCache = createPosterCache({
      db: database.db,
      dir: join(userData, 'cache', 'posters'),
      limitMb: () => settings.get().posterCacheLimitMb,
      fetchBinary
    })

    const stream = createStreamService({ episodes: source.episodes, fetch: electronStreamFetch, isOnline: () => net.isOnline() })
    streamService = stream
    const downloads = createDownloads({ db: database.db, root: join(userData, 'downloads'), source,
      fetch: electronStreamFetch, isOnline: () => net.isOnline(), reveal: shell.showItemInFolder,
      onChanged: () => mainWindow?.webContents.send(IPC_EVENTS.downloadsChanged) })
    downloadsService = downloads
    protocol.handle(DOWNLOAD_SCHEME, createDownloadHandler(downloads.localPath))

    registerPosterProtocol(posterCache)
    cache.purgeExpired(Math.floor(Date.now() / 1000))
    setInterval(() => cache.purgeExpired(Math.floor(Date.now() / 1000)), 60 * 60 * 1000).unref()

    registerIpcHandlers({ settings, source, progress, library, history, stream, downloads })
  } catch (error) {
    dialog.showErrorBox('Yumiko не запустилась', error instanceof Error ? error.message : String(error))
    app.quit()
    return
  }

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  downloadsService?.stop()
  void streamService?.dispose()
  streamService = null
  database?.close()
  database = null
})
