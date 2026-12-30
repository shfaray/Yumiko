import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { HistoryEntry } from '../../shared/domain'
import { ConfirmAction, RowActions, primaryButton, type Confirmation } from '../components/CollectionControls'
import { EmptyState, Page } from '../components/Page'
import { PosterImage } from '../components/PosterImage'
import { ErrorBanner, Skeleton } from '../components/Status'
import { apiCall } from '../lib/api'
import { formatDate, formatDuration } from '../lib/format'

export function HistoryPage({ active, onPlay, onCatalog }: {
  active: boolean; onPlay: (entry: HistoryEntry) => void; onCatalog: () => void
}) {
  const client = useQueryClient()
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const history = useQuery({
    queryKey: ['history'], enabled: active, networkMode: 'always', queryFn: () => apiCall(window.yumiko.history.list())
  })
  const remove = useMutation({
    networkMode: 'always',
    mutationFn: ({ titleId, episodeNumber }: HistoryEntry) => apiCall(window.yumiko.history.remove(titleId, episodeNumber)),
    onSuccess: () => client.invalidateQueries({ queryKey: ['history'] })
  })

  return <Page title="История просмотра" subtitle="Продолжайте с сохранённой позиции">
    {history.isError ? <ErrorBanner title="Не удалось обновить историю" error={history.error} onRetry={() => void history.refetch()} /> : null}
    {remove.isError ? <ErrorBanner compact title="Не удалось удалить запись" error={remove.error} /> : null}
    {history.isPending ? <div className="flex flex-col gap-2">
      {Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-[78px]" />)}
    </div> : null}
    {history.data?.length === 0 ? <EmptyState title="История пуста" hint="Эпизоды появятся здесь после просмотра во встроенном плеере.">
      <button type="button" className={`${primaryButton} mx-auto mt-2`} onClick={onCatalog}>Открыть каталог</button>
    </EmptyState> : null}
    {history.data?.length ? <ul className="flex flex-col gap-2">
      {history.data.map((entry) => <li key={`${entry.titleId}-${entry.episodeNumber}`} className="cinema-panel flex items-center gap-3 p-2.5">
        <PosterImage poster={entry.title.poster} alt="" className="h-16 w-11 shrink-0 rounded-md" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="line-clamp-2 text-sm font-semibold">{entry.title.title}</span>
          <span className="text-xs text-zinc-400">Эпизод {entry.episodeNumber} · {formatDuration(entry.positionSeconds)}</span>
          <span className="text-[11px] text-zinc-500">{formatDate(entry.watchedAt)}</span>
        </div>
        <button type="button" className={primaryButton} onClick={() => onPlay(entry)}>Продолжить</button>
        <RowActions label={`Действия: ${entry.title.title}, эпизод ${entry.episodeNumber}`} actions={[
          { label: 'Удалить запись', danger: true, disabled: remove.isPending, run: () => setConfirmation({
            title: 'Удалить запись из истории?', detail: `Эпизод ${entry.episodeNumber} исчезнет из истории. Позиция просмотра сохранится.`,
            action: 'Удалить', run: () => remove.mutate(entry)
          }) }
        ]} />
      </li>)}
    </ul> : null}
    <ConfirmAction request={confirmation} onClose={() => setConfirmation(null)} />
  </Page>
}
