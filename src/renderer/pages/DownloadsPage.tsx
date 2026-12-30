import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { DownloadAction, DownloadEntry } from '../../shared/downloads'
import { downloadSize, useDownloads } from '../components/DownloadButton'
import { EmptyState, Page } from '../components/Page'
import { apiCall, errorMessage } from '../lib/api'
import { posterUrl } from '../lib/poster'

const tabs = [
  { id: 'active', label: 'В процессе' }, { id: 'done', label: 'Готово' }, { id: 'failed', label: 'С ошибкой' }
] as const

export function DownloadsPage({ onPlay }: { onPlay: (entry: DownloadEntry) => void }) {
  const query = useDownloads()
  const client = useQueryClient()
  const [tab, setTab] = useState<(typeof tabs)[number]['id']>('active')
  const [error, setError] = useState<string | null>(null)
  const entries = query.data?.entries ?? []
  const ready = entries.filter(({ state }) => state === 'done')
  const groups = { done: ready, failed: entries.filter(({ state }) => state === 'failed'),
    active: entries.filter(({ state }) => state !== 'done' && state !== 'failed') }
  const queued = entries.filter(({ state }) => state === 'queued')

  async function act(ids: string[], action: DownloadAction): Promise<void> {
    setError(null)
    try {
      for (const id of ids) await apiCall(window.yumiko.downloads.action(id, action))
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      void client.invalidateQueries({ queryKey: ['downloads'] })
    }
  }

  return <Page title="Загрузки" subtitle={`Занято: ${downloadSize(entries.reduce((sum, entry) => sum + entry.bytesDone, 0))} · Свободно: ${downloadSize(query.data?.freeBytes ?? null)}`}>
    {query.data?.offline ? <p className="text-amber-300">Нет сети. Загрузки из очереди начнутся после подключения.</p> : null}
    {query.error || error ? <p role="alert" className="text-red-300">{error ?? errorMessage(query.error)}</p> : null}
    <div className="flex flex-wrap items-center gap-3">
      {tabs.map(({ id, label }) => <button key={id} type="button" aria-pressed={tab === id}
        className={`rounded-lg px-3 py-2 ${tab === id ? 'bg-zinc-700' : 'bg-zinc-900'}`}
        onClick={() => setTab(id)}>{label} · {groups[id].length}</button>)}
      {ready.length ? <button type="button" className="ml-auto text-sm text-red-300" onClick={() => {
        if (window.confirm('Удалить все готовые загрузки?')) void act(ready.map(({ id }) => id), 'remove')
      }}>Удалить все готовые</button> : null}
    </div>
    {query.isPending ? <p>Читаем очередь…</p> : null}
    {!query.isPending && groups[tab].length === 0 ? <EmptyState title={entries.length ? 'Здесь пока пусто' : 'Пока ничего не скачано'}
      hint="Кнопка «Скачать» есть на странице тайтла и во встроенном плеере." /> : null}
    {groups[tab].map((entry) => <div key={entry.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-zinc-800 p-3">
      {entry.poster ? <img src={posterUrl(entry.poster)} alt="" className="h-14 w-10 rounded object-cover" /> : null}
      <div className="min-w-48 flex-1">
        <div>{entry.title} · эпизод {entry.episodeNumber}</div>
        <div className="text-sm text-zinc-400">{entry.dub} · {entry.quality} · {downloadSize(entry.bytesDone)}</div>
        {entry.state === 'queued' ? <span>В очереди: {queued.indexOf(entry) + 1}</span> : null}
        {entry.state === 'paused' ? <span>На паузе</span> : null}
        {entry.state === 'failed' ? <span className="text-red-300">{failureLabel(entry.errorCode)}</span> : null}
        {entry.state === 'running' ? <div className="flex items-center gap-2 text-xs">
          <progress aria-label="Прогресс загрузки" max={entry.segmentsTotal || 1} value={entry.segmentsTotal ? entry.segmentsDone : undefined} />
          {entry.segmentsTotal ? `${Math.round(100 * entry.segmentsDone / entry.segmentsTotal)}%` : 'Подготовка…'}
          {entry.bytesPerSecond ? ` · ${downloadSize(entry.bytesPerSecond)}/с` : null}
        </div> : null}
      </div>
      {entry.state === 'done' ? <>
        <button type="button" onClick={() => onPlay(entry)}>Смотреть</button>
        <button type="button" onClick={() => void act([entry.id], 'reveal')}>Показать в папке</button>
      </> : null}
      {entry.state === 'running' ? <button type="button" onClick={() => void act([entry.id], 'pause')}>Пауза</button> : null}
      {entry.state === 'paused' || entry.state === 'failed' ? <button type="button" onClick={() => void act([entry.id], 'resume')}>
        {entry.state === 'paused' ? 'Продолжить' : 'Повторить'}</button> : null}
      <button type="button" className="text-red-300" onClick={() => void act([entry.id], 'remove')}>
        {entry.state === 'running' ? 'Отмена' : entry.state === 'queued' ? 'Убрать из очереди' : 'Удалить'}
      </button>
    </div>)}
  </Page>
}

function failureLabel(code: DownloadEntry['errorCode']): string {
  switch (code) {
    case 'offline': return 'Нет сети'
    case 'storage_failed': return 'Нет места или доступа к файлу'
    case 'stream_expired': return 'Ссылка на поток устарела'
    case 'stream_unsupported': return 'Этот поток нельзя скачать'
    default: return 'Не удалось получить поток'
  }
}
