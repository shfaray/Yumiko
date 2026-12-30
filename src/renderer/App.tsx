import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Settings, SettingsPatch } from '../shared/settings'
import { Sidebar, type PageId } from './components/Sidebar'
import { CatalogPage } from './pages/CatalogPage'
import { HistoryPage } from './pages/HistoryPage'
import { HomePage } from './pages/HomePage'
import { LibraryPage } from './pages/LibraryPage'
import { DownloadsPage } from './pages/DownloadsPage'
import { useDownloads } from './components/DownloadButton'
import { SettingsPage } from './pages/SettingsPage'
import { PlayerPage } from './pages/PlayerPage'
import { TitlePage } from './pages/TitlePage'

type Route =
  | { name: 'home' | 'library' | 'history' | 'downloads' | 'settings' }
  | { name: 'catalog'; genreId?: number }
  | { name: 'title'; id: number; from: 'home' | 'catalog'; genreId?: number }
  | { name: 'player'; titleId: number; episodeNumber: number; dub?: string; playerId?: number; downloadId?: string }

export function App(): React.JSX.Element {
  const [route, setRoute] = useState<Route>({ name: 'home' })
  const [settings, setSettings] = useState<Settings | null>(null)
  const [error, setError] = useState<string | null>(null)
  const queryClient = useQueryClient()
  const downloads = useDownloads()
  const downloadCount = downloads.data?.entries.filter(({ state }) => state === 'running' || state === 'queued').length ?? 0

  useEffect(() => window.yumiko.events.onDownloadsChanged(() => {
    void queryClient.invalidateQueries({ queryKey: ['downloads'] })
  }), [queryClient])

  useEffect(() => {
    let cancelled = false
    void window.yumiko.settings.get().then((result) => {
      if (cancelled) {
        return
      }
      if (result.ok) {
        setSettings(result.data)
      } else {
        setError(result.error.message)
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const unsubscribe = window.yumiko.events.onCacheUpdated(({ key }) => {
      if (key === 'feed') {
        void queryClient.invalidateQueries({ queryKey: ['home'] })
      } else if (key.startsWith('title:')) {
        void queryClient.invalidateQueries({ queryKey: ['title', Number(key.slice('title:'.length))] })
      } else if (key.startsWith('videos:')) {
        void queryClient.invalidateQueries({ queryKey: ['episodes', Number(key.slice('videos:'.length))] })
      }
    })
    return unsubscribe
  }, [queryClient])

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = (): void => {
      const theme = settings?.theme ?? 'dark'
      const isDark = theme === 'dark' || (theme === 'system' && media.matches)
      document.documentElement.classList.toggle('dark', isDark)
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [settings?.theme])

  const patchSettings = async (patch: SettingsPatch): Promise<void> => {
    const result = await window.yumiko.settings.set(patch)
    if (result.ok) {
      setSettings(result.data)
      setError(null)
    } else {
      setError(result.error.message)
    }
  }

  const openTitle = (id: number): void => {
    const from = route.name === 'catalog' ? 'catalog' : 'home'
    setRoute({
      name: 'title',
      id,
      from,
      genreId: route.name === 'catalog' ? route.genreId : undefined
    })
  }

  const openPlayer = (titleId: number, episodeNumber: number, dub?: string, playerId?: number): void => {
    setRoute({ name: 'player', titleId, episodeNumber, dub, playerId })
  }

  const activePage: PageId = route.name === 'title' || route.name === 'player' ? 'catalog' : route.name

  const navigate = (page: PageId): void => {
    if (page === 'catalog') {
      setRoute({ name: 'catalog' })
      return
    }
    setRoute({ name: page })
  }

  return (
    <div className="flex h-full bg-zinc-950 text-zinc-100">
      <Sidebar active={activePage} onNavigate={navigate} downloadCount={downloadCount} />
      <main className="relative flex min-w-0 flex-1 flex-col">
        {error ? (
          <div className="border-b border-red-900/60 bg-red-950/40 px-8 py-2 text-xs text-red-300">{error}</div>
        ) : null}

        {route.name === 'home' ? <HomePage onOpenTitle={openTitle} /> : null}
        {route.name === 'catalog' ? (
          <CatalogPage key={route.genreId ?? 'all'} initialGenreId={route.genreId} onOpenTitle={openTitle} />
        ) : null}
        {route.name === 'title' ? (
          <TitlePage
            key={route.id}
            id={route.id}
            settings={settings}
            onSettings={setSettings}
            onDownloads={() => navigate('downloads')}
            onBack={() =>
              setRoute(route.from === 'catalog' ? { name: 'catalog', genreId: route.genreId } : { name: 'home' })
            }
            onOpenTitle={openTitle}
            onGenre={(genreId) => setRoute({ name: 'catalog', genreId })}
            onPlay={(episodeNumber, dub, playerId) => openPlayer(route.id, episodeNumber, dub, playerId)}
          />
        ) : null}
        {route.name === 'player' ? (
          <PlayerPage
            key={`${route.titleId}-${route.episodeNumber}-${route.dub ?? ''}-${route.playerId ?? ''}-${route.downloadId ?? ''}`}
            titleId={route.titleId}
            episodeNumber={route.episodeNumber}
            dub={route.dub}
            playerId={route.playerId}
            downloadId={route.downloadId}
            onDownloads={() => navigate('downloads')}
            settings={settings}
            onSettings={setSettings}
            onExit={() => setRoute(route.downloadId ? { name: 'downloads' } : { name: 'title', id: route.titleId, from: 'home' })}
            onPlay={(episodeNumber, dub, playerId) => openPlayer(route.titleId, episodeNumber, dub, playerId)}
          />
        ) : null}
        {route.name === 'library' ? <LibraryPage onOpenTitle={openTitle} /> : null}
        {route.name === 'history' ? <HistoryPage onOpenTitle={openTitle} /> : null}
        {route.name === 'downloads' ? <DownloadsPage onPlay={(entry) => setRoute({ name: 'player', titleId: entry.titleId,
          episodeNumber: entry.episodeNumber, dub: entry.dub, playerId: entry.playerId, downloadId: entry.id })} /> : null}
        {route.name === 'settings' ? <SettingsPage settings={settings} onPatch={patchSettings} /> : null}
      </main>
    </div>
  )
}
