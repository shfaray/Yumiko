import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ContinueEntry, LibraryStatus } from '../../shared/domain'
import { PosterImage } from '../components/PosterImage'
import { apiCall } from '../lib/api'
import { formatDuration } from '../lib/format'
import { ErrorBanner, Skeleton } from './Status'

/** Ряд «Продолжить смотреть» на главной: до 10 карточек, по одной на тайтл. */
export function ContinueWatching({ onOpenTitle }: { onOpenTitle: (id: number) => void }): React.JSX.Element | null {
  const query = useQuery({
    queryKey: ['continue'],
    networkMode: 'always',
    queryFn: () => apiCall(window.yumiko.progress.continueWatching())
  })

  if (query.data?.length === 0) {
    return null
  }

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-base font-semibold text-zinc-100">Продолжить смотреть</h2>
      {query.isError && !query.data ? <ErrorBanner compact error={query.error} onRetry={() => void query.refetch()} /> : (
      <div className="cinema-resume-row">
        {query.isPending ? Array.from({ length: 3 }, (_, index) => <Skeleton key={index} className="h-20" />) : null}
        {query.data?.map((entry) => (
          <ContinueCard key={entry.titleId} entry={entry} onOpen={onOpenTitle} />
        ))}
      </div>
      )}
    </section>
  )
}

function ContinueCard({ entry, onOpen }: { entry: ContinueEntry; onOpen: (id: number) => void }): React.JSX.Element {
  const fraction =
    entry.durationSeconds > 0 ? Math.min(100, Math.max(0, (entry.positionSeconds / entry.durationSeconds) * 100)) : 0

  return (
    <button
      type="button"
      onClick={() => onOpen(entry.titleId)}
      className="cinema-panel cinema-resume-card flex min-w-0 items-center gap-3 p-2 text-left hover:border-zinc-700"
    >
      <PosterImage poster={entry.title.poster} alt="" className="h-16 w-[30%] shrink-0 rounded-md" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="line-clamp-2 text-xs font-medium text-zinc-200">{entry.title.title}</span>
        <span className="text-[11px] text-zinc-400">
          Эпизод {entry.episodeNumber} · {formatDuration(entry.positionSeconds)}
          {entry.durationSeconds > 0 ? ` из ${formatDuration(entry.durationSeconds)}` : ''}
        </span>
        {entry.lastDub ? <span className="truncate text-[11px] text-zinc-500">{entry.lastDub}</span> : null}
        <div className="mt-auto h-1 overflow-hidden rounded-full bg-zinc-800">
          <div className="cinema-accent h-full rounded-full" style={{ width: `${fraction}%` }} />
        </div>
      </div>
    </button>
  )
}

/** Мутация библиотеки для карточек, истории и страницы тайтла. */
export function useLibraryMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ titleId, status }: { titleId: number; status: LibraryStatus | null }) =>
      apiCall(window.yumiko.library.setStatus(titleId, status)),
    onSuccess: () => {
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: ['library'] }),
        queryClient.invalidateQueries({ queryKey: ['continue'] })
      ])
    }
  })
}
