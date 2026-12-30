import type { HomeData, TitleSummary } from '../../shared/domain'
import { formatDate, formatDuration, plural } from '../lib/format'
import { PosterImage } from './PosterImage'

export function TitleCard({
  title,
  onOpen,
  wide = false
}: {
  title: TitleSummary
  onOpen: (id: number) => void
  wide?: boolean
}): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={() => onOpen(title.id)}
      className={`group flex flex-col gap-2 text-left ${wide ? 'w-full' : 'cinema-shelf-card'}`}
    >
      <div className="relative overflow-hidden rounded-lg border border-zinc-800">
        <PosterImage
          poster={title.poster}
          alt={title.title}
          className="aspect-[2/3] w-full transition-transform duration-200 group-hover:scale-[1.03]"
        />
        {title.rating !== null ? (
          <span className="absolute right-1.5 top-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[11px] font-medium text-amber-300">
            ★ {title.rating.toFixed(1)}
          </span>
        ) : null}
      </div>
      <div className="flex flex-col gap-0.5">
        <span className="line-clamp-2 text-xs leading-snug text-zinc-200 group-hover:text-zinc-50">{title.title}</span>
        <span className="text-[11px] text-zinc-500">
          {[title.year, title.typeLabel].filter(Boolean).join(' · ') || '\u00a0'}
        </span>
      </div>
    </button>
  )
}

export function SectionRow({
  title,
  children
}: {
  title: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-base font-semibold text-zinc-100">{title}</h2>
      <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-2">{children}</div>
    </section>
  )
}

export function EpisodeCard({
  episode,
  onOpen
}: {
  episode: HomeData['newEpisodes'][number]
  onOpen: (id: number) => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={() => onOpen(episode.title.id)}
      className="flex w-[300px] shrink-0 gap-3 rounded-xl border border-zinc-800 bg-zinc-900/50 p-2.5 text-left transition-colors hover:border-zinc-700"
    >
      <PosterImage
        poster={episode.title.poster}
        alt={episode.title.title}
        className="h-[86px] w-[58px] shrink-0 rounded-md"
      />
      <div className="flex min-w-0 flex-col gap-1">
        <span className="line-clamp-2 text-xs font-medium text-zinc-200">{episode.title.title}</span>
        <span className="text-[11px] text-zinc-400">
          Эпизод {episode.episodeTitle}
          {episode.dub ? ` · ${episode.dub}` : ''}
        </span>
        <span className="text-[11px] text-zinc-500">
          {episode.player}
          {episode.date ? ` · ${formatDate(episode.date)}` : ''}
        </span>
      </div>
    </button>
  )
}

export function OngoingCard({
  item,
  onOpen
}: {
  item: HomeData['ongoing'][number]
  onOpen: (id: number) => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={() => onOpen(item.title.id)}
      className="flex w-[260px] shrink-0 gap-3 rounded-xl border border-zinc-800 bg-zinc-900/50 p-2.5 text-left transition-colors hover:border-zinc-700"
    >
      <PosterImage poster={item.title.poster} alt={item.title.title} className="h-[108px] w-[72px] shrink-0 rounded-md" />
      <div className="flex min-w-0 flex-col gap-1">
        <span className="line-clamp-2 text-xs font-medium text-zinc-200">{item.title.title}</span>
        <span className="text-[11px] text-zinc-400">
          {item.count > 0
            ? `${item.aired} из ${item.count} ${plural(item.count, 'серии', 'серий', 'серий')}`
            : 'Эпизоды не вышли'}
        </span>
        {item.nextDate ? (
          <span className="text-[11px] text-zinc-500">Следующая серия: {formatDate(item.nextDate)}</span>
        ) : null}
      </div>
    </button>
  )
}

export function EpisodeDuration({ seconds }: { seconds: number }): React.JSX.Element {
  return <span className="text-[11px] text-zinc-500">{formatDuration(seconds)}</span>
}
