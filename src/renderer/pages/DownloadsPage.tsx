import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { DownloadAction, DownloadEntry } from '../../shared/downloads'
import { CollectionTabs, ConfirmAction, RowActions, primaryButton, secondaryButton, type Confirmation } from '../components/CollectionControls'
import { downloadSize, useDownloads } from '../components/DownloadButton'
import { EmptyState, Page } from '../components/Page'
import { PosterImage } from '../components/PosterImage'
import { ErrorBanner, Skeleton } from '../components/Status'
import { apiCall } from '../lib/api'

const tabs = [
  { id: 'active', label: 'В процессе' }, { id: 'done', label: 'Готово' }, { id: 'failed', label: 'С ошибкой' }
] as const

export function DownloadsPage({ onPlay }: { onPlay: (entry: DownloadEntry) => void }) {
  const query = useDownloads()
  const client = useQueryClient()
  const [tab, setTab] = useState<(typeof tabs)[number]['id']>('active')
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const mutation = useMutation({
    networkMode: 'always',
    mutationFn: async ({ ids, action }: { ids: string[]; action: DownloadAction }) => {
      for (const id of ids) {
        if (!await apiCall(window.yumiko.downloads.action(id, action))) {
          throw new Error('Загрузка изменилась или больше недоступна. Проверьте список и повторите действие.')
        }
      }
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['downloads'] })
  })
  const entries = query.data?.entries ?? []
  const ready = entries.filter(({ state }) => state === 'done')
  const groups = { done: ready, failed: entries.filter(({ state }) => state === 'failed'),
    active: entries.filter(({ state }) => state !== 'done' && state !== 'failed') }
  const queuePositions = new Map(entries.filter(({ state }) => state === 'queued').map(({ id }, index) => [id, index + 1]))
  const used = downloadSize(entries.reduce((sum, entry) => sum + entry.bytesDone, 0))
  const free = query.data?.freeBytes == null ? 'неизвестно' : downloadSize(query.data.freeBytes)

  return <Page title="Загрузки" subtitle={query.data ? `Занято загрузками: ${used} · Свободно на диске: ${free}` : undefined}>
    {query.data?.offline ? <p role="status" className="rounded-xl border border-amber-900/50 bg-amber-950 px-4 py-2 text-sm text-amber-200">
      Нет сети. Готовые эпизоды доступны на вкладке «Готово». Очередь возобновится после подключения.
    </p> : null}
    {query.isError ? <ErrorBanner title="Не удалось обновить загрузки" error={query.error} onRetry={() => void query.refetch()} /> : null}
    {mutation.isError ? <ErrorBanner compact title="Не удалось выполнить действие" error={mutation.error} /> : null}
    <CollectionTabs active={tab} onSelect={setTab} items={tabs.map((item) => ({ ...item, count: groups[item.id].length }))} />
    {tab === 'done' && ready.length ? <button type="button" disabled={mutation.isPending}
      className="cinema-control cinema-danger self-end" onClick={() => setConfirmation({
        title: 'Удалить все готовые загрузки?', detail: 'Эпизоды будут удалены с диска. Очередь и позиции просмотра сохранятся.',
        action: 'Удалить все готовые', run: () => mutation.mutate({ ids: ready.map(({ id }) => id), action: 'remove' })
      })}>Удалить все готовые</button> : null}
    {query.isPending ? <div className="flex flex-col gap-2">
      {Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-[78px]" />)}
    </div> : null}
    {query.data && groups[tab].length === 0 ? <EmptyState title={entries.length ? 'В этой вкладке пусто' : 'Пока ничего не скачано'}
      hint="Кнопка «Скачать» есть на странице тайтла и во встроенном плеере." /> : null}
    {groups[tab].length ? <ul className="flex flex-col gap-2">
      {groups[tab].map((entry) => <DownloadRow key={entry.id} entry={entry} position={queuePositions.get(entry.id)}
        busy={mutation.isPending} onPlay={() => onPlay(entry)}
        onAction={(action) => mutation.mutate({ ids: [entry.id], action })}
        onRemove={(action) => setConfirmation({ title: `${action}?`, action,
          detail: `«${entry.title}», эпизод ${entry.episodeNumber} (${entry.quality}). Данные этой загрузки будут удалены с диска.`,
          run: () => mutation.mutate({ ids: [entry.id], action: 'remove' }) })} />)}
    </ul> : null}
    <ConfirmAction request={confirmation} onClose={() => setConfirmation(null)} />
  </Page>
}

function DownloadRow({ entry, position, busy, onPlay, onAction, onRemove }: {
  entry: DownloadEntry; position?: number; busy: boolean
  onPlay: () => void; onAction: (action: DownloadAction) => void; onRemove: (label: string) => void
}) {
  const removeLabel = entry.state === 'running' ? 'Отменить загрузку' : entry.state === 'queued' ? 'Убрать из очереди' : 'Удалить загрузку'
  const remove = () => onRemove(removeLabel)

  return <li className="cinema-panel flex flex-wrap items-center gap-3 p-2.5">
    <PosterImage poster={entry.poster} alt="" className="h-16 w-11 shrink-0 rounded-md" />
    <div className="flex min-w-40 flex-1 flex-col gap-1">
      <span className="line-clamp-2 text-sm font-semibold">{entry.title} · эпизод {entry.episodeNumber}</span>
      <span className="text-xs text-zinc-400">{entry.dub} · {entry.quality} · {downloadSize(entry.bytesDone)}</span>
      {entry.state === 'done' ? <span className="text-xs text-zinc-500">Доступен без сети</span> : null}
      {entry.state === 'queued' ? <span className="text-xs text-zinc-400">В очереди: {position}</span> : null}
      {entry.state === 'paused' ? <span className="text-xs text-zinc-400">На паузе</span> : null}
      {entry.state === 'failed' ? <span className="cinema-danger text-xs">{failureLabel(entry.errorCode)}</span> : null}
      {entry.state === 'running' ? <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
        <progress className="cinema-download-progress" aria-label="Прогресс загрузки" max={entry.segmentsTotal || 1}
          value={entry.segmentsTotal ? entry.segmentsDone : undefined} />
        {entry.segmentsTotal ? `${Math.round(100 * entry.segmentsDone / entry.segmentsTotal)}%` : 'Подготовка…'}
        {entry.bytesPerSecond ? ` · ${downloadSize(entry.bytesPerSecond)}/с` : null}
      </div> : null}
    </div>
    <div className="ml-auto flex flex-wrap items-center gap-2">
      {entry.state === 'done' ? <button type="button" className={primaryButton} onClick={onPlay}>Смотреть</button> : null}
      {entry.state === 'running' ? <button type="button" className={secondaryButton} disabled={busy} onClick={() => onAction('pause')}>Пауза</button> : null}
      {entry.state === 'paused' || entry.state === 'failed' ? <button type="button" className={primaryButton} disabled={busy}
        onClick={() => onAction('resume')}>{entry.state === 'paused' ? 'Продолжить' : 'Повторить'}</button> : null}
      {entry.state === 'running' || entry.state === 'queued' ? <button type="button" className="cinema-control cinema-danger"
        disabled={busy} onClick={remove}>{removeLabel}</button> : <RowActions label={`Действия: ${entry.title}, эпизод ${entry.episodeNumber}, ${entry.quality}`} actions={[
          ...(entry.state === 'done' ? [{ label: 'Показать в папке', disabled: busy, run: () => onAction('reveal') }] : []),
          { label: removeLabel, danger: true, disabled: busy, run: remove }
        ]} />}
    </div>
  </li>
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
