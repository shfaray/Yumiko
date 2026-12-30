import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ContinueEntry, LibraryStatus } from '../../shared/domain'
import { PosterImage } from '../components/PosterImage'
import { apiCall } from '../lib/api'
import { formatDuration } from '../lib/format'

/** Ряд «Продолжить смотреть» на главной: до 10 карточек, по одной на тайтл. */
export function ContinueWatching({ onOpenTitle }: { onOpenTitle: (id: number) => void }): React.JSX.Element | null {
  const query = useQuery({
    queryKey: ['continue'],
    queryFn: () => apiCall(window.yumiko.progress.continueWatching())
  })

  if (query.isPending || query.isError || query.data.length === 0) {
    return null
  }

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-base font-semibold text-zinc-100">Продолжить смотреть</h2>
      <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-2">
        {query.data.map((entry) => (
          <ContinueCard key={entry.titleId} entry={entry} onOpen={onOpenTitle} />
        ))}
      </div>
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
      className="flex w-[330px] shrink-0 gap-3 rounded-xl border border-zinc-800 bg-zinc-900/50 p-2.5 text-left transition-colors hover:border-zinc-700"
    >
      <PosterImage poster={entry.title.poster} alt={entry.title.title} className="h-[100px] w-[66px] shrink-0 rounded-md" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="line-clamp-2 text-xs font-medium text-zinc-200">{entry.title.title}</span>
        <span className="text-[11px] text-zinc-400">
          Эпизод {entry.episodeNumber} · {formatDuration(entry.positionSeconds)}
          {entry.durationSeconds > 0 ? ` из ${formatDuration(entry.durationSeconds)}` : ''}
        </span>
        {entry.lastDub ? <span className="truncate text-[11px] text-zinc-500">{entry.lastDub}</span> : null}
        <div className="mt-auto h-1 overflow-hidden rounded-full bg-zinc-800">
          <div className="h-full rounded-full bg-red-600" style={{ width: `${fraction}%` }} />
        </div>
      </div>
    </button>
  )
}

/** Мутация библиотеки для карточек, истории и страницы тайтла. */
export function useLibraryMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ titleId, status }: { titleId: number; status: LibraryStatus | null }) =>
      apiCall(window.yumiko.library.setStatus(titleId, status)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['library'] })
      void queryClient.invalidateQueries({ queryKey: ['continue'] })
    }
  })
}
