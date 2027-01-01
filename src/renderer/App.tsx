import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Settings, SettingsPatch } from '../shared/settings'
import { DEFAULT_APPEARANCE } from '../shared/settings'
import { Sidebar, pageLabel, type PageId } from './components/Sidebar'
import { QuickSearch } from './components/QuickSearch'
import { accentForeground } from './lib/appearance'
import { CatalogPage } from './pages/CatalogPage'
import { HistoryPage } from './pages/HistoryPage'
import { HomePage } from './pages/HomePage'
import { LibraryPage } from './pages/LibraryPage'
import { DownloadsPage } from './pages/DownloadsPage'
import { useDownloads } from './components/DownloadButton'
import { SettingsPage } from './pages/SettingsPage'
import { PlayerPage } from './pages/PlayerPage'
import { TitlePage } from './pages/TitlePage'

type Section = { name: PageId; genreId?: number; query?: string }
type TitleRoute = { name: 'title'; id: number; from: Section }
type Route = Section | TitleRoute | {
  name: 'player'; titleId: number; episodeNumber: number; dub?: string; playerId?: number; downloadId?: string
  exit: TitleRoute | Section
}

export function App(): React.JSX.Element {
  const [route, setRoute] = useState<Route>({ name: 'home' })
  const [settings, setSettings] = useState<Settings | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
  const [sectionKey, setSectionKey] = useState(0)
  const searchTrigger = useRef<HTMLElement | null>(null)
  const quickSearchButton = useRef<HTMLButtonElement>(null)
  const appearance = settings ?? DEFAULT_APPEARANCE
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

  useEffect(() => {
    if (route.name === 'player') return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!event.ctrlKey || event.altKey || event.shiftKey || event.metaKey || event.key.toLowerCase() !== 'k') return
      if (document.querySelector('dialog[open]')) return
      event.preventDefault()
      if (searchOpen) return
      searchTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      setSearchOpen(true)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [route.name, searchOpen])

  const patchSettings = async (patch: SettingsPatch): Promise<void> => {
    const result = await window.yumiko.settings.set(patch)
    if (result.ok) {
      setSettings(result.data)
      setError(null)
    } else {
      setError(result.error.message)
    }
  }

  const section = route.name === 'title' ? route.from
    : route.name === 'player' ? (route.exit.name === 'title' ? route.exit.from : route.exit) : route
  const openTitle = (id: number): void => setRoute({ name: 'title', id, from: section })

  const openPlayer = (titleId: number, episodeNumber: number, dub?: string, playerId?: number): void => {
    const exit = route.name === 'player' ? route.exit : { name: 'title' as const, id: titleId, from: section }
    setRoute({ name: 'player', titleId, episodeNumber, dub, playerId, exit })
  }

  const navigate = (page: PageId, options?: Pick<Section, 'genreId' | 'query'>): void => {
    setSectionKey((key) => key + 1)
    setRoute({ name: page, ...options })
  }

  const closeSearch = (restoreFocus = true): void => {
    setSearchOpen(false)
    if (restoreFocus) {
      const target = searchTrigger.current
      requestAnimationFrame(() => (target?.isConnected && target !== document.body ? target : quickSearchButton.current)?.focus())
    }
  }

  return (
    <div className="cinema-shell" data-gradients={appearance.gradients} data-animations={appearance.animations}
      data-density={appearance.cardDensity} style={{ '--accent': appearance.accent,
        '--accent-foreground': accentForeground(appearance.accent) } as React.CSSProperties}>
      <div className="contents" inert={route.name === 'player'}>
        <Sidebar active={section.name} onNavigate={navigate} downloadCount={downloadCount} />
        <main className="cinema-desk">
          <header className="cinema-topbar">
            <span>{route.name === 'title' ? `${pageLabel(section.name)} / Тайтл` : pageLabel(section.name)}</span>
            <button ref={quickSearchButton} type="button" aria-keyshortcuts="Control+K" onClick={(event) => {
              searchTrigger.current = event.currentTarget
              setSearchOpen(true)
            }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.7" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></svg>
              Поиск <kbd>Ctrl+K</kbd>
            </button>
          </header>
          {error ? (
            <div role="alert" className="border-b border-red-900/60 bg-red-950 px-8 py-2 text-xs text-red-300">{error}</div>
          ) : null}

          {/* Keep the originating list mounted so its filters, loaded pages and scroll position survive. */}
          <div key={sectionKey} className="cinema-screen" hidden={route.name === 'title' || route.name === 'player'}>
            {section.name === 'home' ? <HomePage onOpenTitle={openTitle} /> : null}
            {section.name === 'catalog' ? (
              <CatalogPage initialGenreId={section.genreId} initialQuery={section.query} onOpenTitle={openTitle} />
            ) : null}
            {section.name === 'library' ? <LibraryPage onOpenTitle={openTitle} onCatalog={() => navigate('catalog')} /> : null}
            {section.name === 'history' ? <HistoryPage active={route.name === 'history'} onCatalog={() => navigate('catalog')} onPlay={(entry) => setRoute({
              name: 'player', titleId: entry.titleId, episodeNumber: entry.episodeNumber,
              dub: entry.lastDub ?? undefined, playerId: entry.lastPlayerId ?? undefined, exit: section
            })} /> : null}
            {section.name === 'downloads' ? (
              <DownloadsPage onPlay={(entry) => setRoute({
                name: 'player', titleId: entry.titleId, episodeNumber: entry.episodeNumber,
                dub: entry.dub, playerId: entry.playerId, downloadId: entry.id, exit: section
              })} />
            ) : null}
            {section.name === 'settings' ? <SettingsPage settings={settings} onPatch={patchSettings} /> : null}
          </div>
          {route.name === 'title' ? (
            <div className="cinema-screen">
              <TitlePage
                key={route.id}
                id={route.id}
                settings={settings}
                onSettings={setSettings}
                onDownloads={() => navigate('downloads')}
                onBack={() => setRoute(route.from)}
                onOpenTitle={openTitle}
                onGenre={(genreId) => navigate('catalog', { genreId })}
                onPlay={(episodeNumber, dub, playerId) => openPlayer(route.id, episodeNumber, dub, playerId)}
              />
            </div>
          ) : null}
        </main>
      </div>
      {route.name === 'player' ? (
        <div className="cinema-player cinema-hero">
          <PlayerPage
            key={`${route.titleId}-${route.episodeNumber}-${route.dub ?? ''}-${route.playerId ?? ''}-${route.downloadId ?? ''}`}
            titleId={route.titleId}
            episodeNumber={route.episodeNumber}
            dub={route.dub}
            playerId={route.playerId}
            downloadId={route.downloadId}
            onDownloads={() => navigate('downloads')}
            onPlayDownload={(downloadId, episodeNumber) => setRoute({ ...route, episodeNumber, downloadId })}
            settings={settings}
            onSettings={setSettings}
            onExit={() => setRoute(route.exit)}
            onBackToTitle={() => openTitle(route.titleId)}
            onPlay={(episodeNumber, dub, playerId) => openPlayer(route.titleId, episodeNumber, dub, playerId)}
          />
        </div>
      ) : null}
      {searchOpen && route.name !== 'player' ? <QuickSearch onClose={closeSearch} onTitle={(id) => {
        closeSearch(false)
        openTitle(id)
      }} onCatalog={(query) => {
        closeSearch(false)
        navigate('catalog', { query })
      }} /> : null}
    </div>
  )
}
