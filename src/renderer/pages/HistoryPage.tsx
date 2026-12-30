import { useQuery, useQueryClient } from '@tanstack/react-query'
import { PosterImage } from '../components/PosterImage'
import { ErrorBanner, Skeleton } from '../components/Status'
import { apiCall } from '../lib/api'
import { formatDate, formatDuration } from '../lib/format'

export function HistoryPage({ onOpenTitle }: { onOpenTitle: (id: number) => void }): React.JSX.Element {
  const queryClient = useQueryClient()
  const history = useQuery({
    queryKey: ['history'],
    queryFn: () => apiCall(window.yumiko.history.list())
  })

  const remove = async (titleId: number, episodeNumber: number): Promise<void> => {
    await apiCall(window.yumiko.history.remove(titleId, episodeNumber))
    await queryClient.invalidateQueries({ queryKey: ['history'] })
  }

  return (
    <div className="flex flex-col gap-5 overflow-y-auto px-8 py-7">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-50">История</h1>
        <p className="text-sm text-zinc-400">Одна строка на эпизод; повторный просмотр поднимает её наверх</p>
      </header>

      {history.isPending ? (
        <div className="flex flex-col gap-2">
          {Array.from({ length: 6 }).map((_, index) => (
            <Skeleton key={index} className="h-[76px]" />
          ))}
        </div>
      ) : history.isError ? (
        <ErrorBanner error={history.error} onRetry={() => void history.refetch()} />
      ) : history.data.length === 0 ? (
        <div className="grid flex-1 place-items-center rounded-xl border border-dashed border-zinc-800 px-6 py-16 text-center">
          <div className="flex max-w-sm flex-col gap-2">
            <p className="text-sm text-zinc-300">История пуста</p>
            <p className="text-xs leading-relaxed text-zinc-500">
              Эпизоды появятся здесь после просмотра во встроенном плеере.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {history.data.map((entry) => (
            <div
              key={`${entry.titleId}-${entry.episodeNumber}`}
              className="flex items-center gap-4 rounded-xl border border-zinc-800 bg-zinc-900/40 px-3 py-2.5"
            >
              <PosterImage
                poster={entry.title.poster}
                alt={entry.title.title}
                className="h-[72px] w-[48px] shrink-0 rounded-md"
              />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="line-clamp-1 text-sm text-zinc-200">{entry.title.title}</span>
                <span className="text-[11px] text-zinc-400">
                  Серия {entry.episodeNumber} · до {formatDuration(entry.positionSeconds)}
                </span>
                <span className="text-[11px] text-zinc-500">{formatDate(entry.watchedAt)}</span>
              </div>
              <button
                type="button"
                onClick={() => onOpenTitle(entry.titleId)}
                className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 transition-colors hover:bg-zinc-800"
              >
                Продолжить
              </button>
              <button
                type="button"
                onClick={() => void remove(entry.titleId, entry.episodeNumber)}
                aria-label="Удалить запись"
                className="rounded-lg px-2 py-1.5 text-xs text-zinc-500 transition-colors hover:text-red-400"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
