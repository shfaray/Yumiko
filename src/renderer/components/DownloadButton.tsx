import { useId, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { DownloadQuality, DownloadTarget } from '../../shared/downloads'
import type { Settings } from '../../shared/settings'
import { apiCall, errorMessage } from '../lib/api'
import { primaryButton, secondaryButton } from './CollectionControls'
import { ErrorBanner, Skeleton } from './Status'

export function useDownloads() {
  return useQuery({ queryKey: ['downloads'], queryFn: () => apiCall(window.yumiko.downloads.list()), refetchInterval: 2500, networkMode: 'always' })
}

export function downloadSize(bytes: number | null): string {
  return bytes === null ? 'размер неизвестен' : `${(bytes / 1048576).toFixed(1)} МБ`
}

export function DownloadButton({ target, settings, onSettings }: {
  target: DownloadTarget
  settings: Settings | null
  onSettings: (settings: Settings) => void
}) {
  const preferred = settings?.defaultQuality ?? '720p'
  const title = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const client = useQueryClient()
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState<DownloadQuality>(preferred)
  const [busy, setBusy] = useState(false)
  const [remember, setRemember] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const options = useQuery({ queryKey: ['download-options', target], enabled: open, retry: false, networkMode: 'always',
    queryFn: () => apiCall(window.yumiko.downloads.options(target)) })
  const chosen = options.data?.find(({ quality }) => quality === selected) ?? options.data?.[0]

  async function enqueue(quality: DownloadQuality, save = false, showError = false): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      await apiCall(window.yumiko.downloads.enqueue({ ...target, quality }))
      await client.invalidateQueries({ queryKey: ['downloads'] })
      if (save) {
        onSettings(await apiCall(window.yumiko.settings.set({ defaultQuality: quality, skipDownloadQualityPrompt: true })))
      }
      dialog.current?.close()
    } catch (error) {
      setError(errorMessage(error))
      if (showError) {
        setOpen(true)
        dialog.current?.showModal()
      }
    } finally {
      setBusy(false)
    }
  }

  return <>
    <button type="button" disabled={busy} className={secondaryButton} onClick={() => {
      setSelected(preferred)
      setRemember(false)
      setError(null)
      if (settings?.skipDownloadQualityPrompt) {
        void enqueue(preferred, false, true)
        return
      }
      setOpen(true)
      dialog.current?.showModal()
    }}>Скачать</button>
    <dialog ref={dialog} onClose={() => setOpen(false)} aria-labelledby={title}
      className="cinema-panel cinema-modal">
      <h2 id={title} className="font-semibold">Скачать эпизод {target.episodeNumber}</h2>
      {options.isPending ? <div role="status"><span className="sr-only">Проверяем доступные качества</span><Skeleton className="h-10" /></div> : null}
      {error ? <p role="alert" className="cinema-danger text-sm">{error}</p> : null}
      {options.error && !error ? <ErrorBanner compact title="Качество недоступно" error={options.error} onRetry={() => void options.refetch()} /> : null}
      {chosen ? <label className="grid gap-2 text-sm">
        Качество и примерный размер
        <select aria-label="Качество" className="w-full rounded-lg border border-zinc-700 bg-zinc-950 p-2" value={chosen.quality}
          disabled={busy} onChange={(event) => setSelected(event.target.value as DownloadQuality)}>
          {options.data?.map(({ quality, bytes }) => <option key={quality} value={quality}>{quality} · {downloadSize(bytes)}</option>)}
        </select>
      </label> : null}
      {chosen ? <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
        Больше не спрашивать
      </label> : null}
      <div className="flex justify-end gap-2">
        <button type="button" className={secondaryButton} onClick={() => dialog.current?.close()}>Закрыть</button>
        <button type="button" disabled={!chosen || busy} className={primaryButton} onClick={() => {
          if (chosen) void enqueue(chosen.quality, remember)
        }}>
          {busy ? 'Добавляем…' : 'Скачать'}
        </button>
      </div>
    </dialog>
  </>
}
