import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { LibraryEntry, LibraryStatus } from '../../shared/domain'
import { useLibraryMutation } from '../components/ContinueWatching'
import { PosterImage } from '../components/PosterImage'
import { ErrorBanner, Skeleton } from '../components/Status'
import { apiCall } from '../lib/api'
import { LIBRARY_STATUS_LABELS, LIBRARY_STATUS_ORDER } from '../lib/labels'

export function LibraryPage({ onOpenTitle }: { onOpenTitle: (id: number) => void }): React.JSX.Element {
  const [active, setActive] = useState<LibraryStatus>('watching')
  const library = useQuery({
    queryKey: ['library'],
    queryFn: () => apiCall(window.yumiko.library.list())
  })
  const mutation = useLibraryMutation()

  const entries = library.data ?? []
  const visible = entries.filter((entry) => entry.status === active)

  return (
    <div className="flex flex-col gap-5 overflow-y-auto px-8 py-7">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-50">Библиотека</h1>
        <p className="text-sm text-zinc-400">Тайтлы по статусам; прогресс и история живут отдельно</p>
      </header>

      <div className="flex gap-1 border-b border-zinc-800">
        {LIBRARY_STATUS_ORDER.map((status) => {
          const count = entries.filter((entry) => entry.status === status).length
          return (
            <button
              key={status}
              type="button"
              onClick={() => setActive(status)}
              className={`-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm transition-colors ${
                active === status
                  ? 'border-red-600 text-zinc-100'
                  : 'border-transparent text-zinc-500 hover:text-zinc-300'
              }`}
            >
              {LIBRARY_STATUS_LABELS[status]}
              <span className="rounded bg-zinc-800 px-1.5 text-[11px] text-zinc-400">{count}</span>
            </button>
          )
        })}
      </div>

      {library.isPending ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-4">
          {Array.from({ length: 8 }).map((_, index) => (
            <Skeleton key={index} className="h-[280px]" />
          ))}
        </div>
      ) : library.isError ? (
        <ErrorBanner error={library.error} onRetry={() => void library.refetch()} />
      ) : visible.length === 0 ? (
        <div className="grid flex-1 place-items-center rounded-xl border border-dashed border-zinc-800 px-6 py-16 text-center">
          <div className="flex max-w-sm flex-col gap-2">
            <p className="text-sm text-zinc-300">В этой вкладке пусто</p>
            <p className="text-xs leading-relaxed text-zinc-500">
              Откройте тайтл и нажмите «В библиотеку», чтобы выбрать статус.
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-4">
          {visible.map((entry) => (
            <LibraryCard
              key={entry.titleId}
              entry={entry}
              busy={mutation.isPending}
              onOpen={onOpenTitle}
              onChange={(status) => mutation.mutate({ titleId: entry.titleId, status })}
              onRemove={() => {
                if (window.confirm('Убрать тайтл из библиотеки? Прогресс и история сохранятся.')) {
                  mutation.mutate({ titleId: entry.titleId, status: null })
                }
              }}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function LibraryCard({
  entry,
  busy,
  onOpen,
  onChange,
  onRemove
}: {
  entry: LibraryEntry
  busy: boolean
  onOpen: (id: number) => void
  onChange: (status: LibraryStatus) => void
  onRemove: () => void
}): React.JSX.Element {
  return (
    <div className="flex flex-col gap-2">
      <button type="button" onClick={() => onOpen(entry.titleId)} className="group relative overflow-hidden rounded-lg border border-zinc-800">
        <PosterImage
          poster={entry.title.poster}
          alt={entry.title.title}
          className="aspect-[2/3] w-full transition-transform duration-200 group-hover:scale-[1.03]"
        />
      </button>
      <span className="line-clamp-2 text-xs leading-snug text-zinc-200">{entry.title.title}</span>
      <select
        value={entry.status}
        disabled={busy}
        onChange={(event) => onChange(event.target.value as LibraryStatus)}
        className="rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300 outline-none focus:border-zinc-600 disabled:opacity-50"
      >
        {LIBRARY_STATUS_ORDER.map((status) => (
          <option key={status} value={status}>
            {LIBRARY_STATUS_LABELS[status]}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={busy}
        onClick={onRemove}
        className="text-left text-[11px] text-zinc-500 transition-colors hover:text-red-400 disabled:opacity-50"
      >
        Убрать из библиотеки
      </button>
    </div>
  )
}
