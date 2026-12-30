import { useEffect, useState } from 'react'
import type { Settings, SettingsPatch } from '../shared/settings'
import { Sidebar, type PageId } from './components/Sidebar'
import { CatalogPage, DownloadsPage, HistoryPage, HomePage, LibraryPage } from './pages/SimplePages'
import { SettingsPage } from './pages/SettingsPage'

export function App(): React.JSX.Element {
  const [page, setPage] = useState<PageId>('home')
  const [settings, setSettings] = useState<Settings | null>(null)
  const [error, setError] = useState<string | null>(null)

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

  return (
    <div className="flex h-full bg-zinc-950 text-zinc-100">
      <Sidebar active={page} onNavigate={setPage} />
      <main className="relative flex min-w-0 flex-1 flex-col">
        {error ? (
          <div className="border-b border-red-900/60 bg-red-950/40 px-8 py-2 text-xs text-red-300">{error}</div>
        ) : null}
        {page === 'home' ? <HomePage /> : null}
        {page === 'catalog' ? <CatalogPage /> : null}
        {page === 'library' ? <LibraryPage /> : null}
        {page === 'history' ? <HistoryPage /> : null}
        {page === 'downloads' ? <DownloadsPage /> : null}
        {page === 'settings' ? <SettingsPage settings={settings} onPatch={patchSettings} /> : null}
      </main>
    </div>
  )
}
