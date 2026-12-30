import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { HomeData } from '../../shared/domain'
import { EpisodeCard, OngoingCard, SectionRow, TitleCard } from '../components/Cards'
import { ContinueWatching } from '../components/ContinueWatching'
import { ErrorBanner, Skeleton, StaleBanner } from '../components/Status'
import { EmptyState } from '../components/Page'
import { apiCall } from '../lib/api'
import { PosterImage } from '../components/PosterImage'

interface HomePageProps {
  onOpenTitle: (id: number) => void
}

export function HomePage({ onOpenTitle }: HomePageProps): React.JSX.Element {
  const home = useQuery({
    queryKey: ['home'],
    networkMode: 'always',
    queryFn: () => apiCall(window.yumiko.catalog.home())
  })

  const popular = useQuery({
    queryKey: ['catalog', 'popular'],
    networkMode: 'always',
    queryFn: () => apiCall(window.yumiko.catalog.search({ sort: 'rating', limit: 20, offset: 0 })),
    staleTime: 10 * 60 * 1000
  })

  const feed = home.data?.data
  const hasFeed = feed && (feed.hero.length || feed.newTitles.length || feed.newEpisodes.length || feed.ongoing.length)

  return (
    <div className="cinema-page flex flex-col gap-6 overflow-y-auto">
      {home.data?.stale || home.data?.offline ? <StaleBanner offline={home.data.offline} /> : null}
      {feed?.hero.length ? <Hero items={feed.hero} onOpenTitle={onOpenTitle} /> : home.isPending ? (
        <Skeleton className="h-[320px] shrink-0" />
      ) : home.isError && !feed ? <ErrorBanner error={home.error} onRetry={() => void home.refetch()} /> : null}

      <ContinueWatching onOpenTitle={onOpenTitle} />

      {feed && !hasFeed && popular.isSuccess && popular.data.items.length === 0 ? (
        <EmptyState title="На главной пока ничего нет" hint="Попробуйте поискать тайтл в каталоге." />
      ) : null}

      {feed && feed.newTitles.length > 0 ? (
        <SectionRow title="Новинки">
          {feed.newTitles.map((title) => (
            <TitleCard key={title.id} title={title} onOpen={onOpenTitle} />
          ))}
        </SectionRow>
      ) : null}

      {feed && feed.newEpisodes.length > 0 ? (
        <SectionRow title="Новые эпизоды">
          {feed.newEpisodes.map((episode) => (
            <EpisodeCard key={episode.videoId} episode={episode} onOpen={onOpenTitle} />
          ))}
        </SectionRow>
      ) : null}

      {feed && feed.ongoing.length > 0 ? (
        <SectionRow title="Онгоинги">
          {feed.ongoing.map((item) => (
            <OngoingCard key={item.title.id} item={item} onOpen={onOpenTitle} />
          ))}
        </SectionRow>
      ) : popular.isPending ? (
        <SectionRow title="Популярное">
          {Array.from({ length: 5 }, (_, index) => <Skeleton key={index} className="cinema-shelf-card aspect-[2/3]" />)}
        </SectionRow>
      ) : popular.isError && feed && !popular.data ? (
        <section className="flex flex-col gap-2">
          <h2 className="font-semibold">Популярное</h2>
          <ErrorBanner compact error={popular.error} onRetry={() => void popular.refetch()} />
        </section>
      ) : null}

      {popular.data && popular.data.items.length > 0 ? (
        <SectionRow title="Популярное">
          {popular.data.items.map((title) => (
            <TitleCard key={title.id} title={title} onOpen={onOpenTitle} />
          ))}
        </SectionRow>
      ) : null}
    </div>
  )
}

function Hero({ items, onOpenTitle }: { items: HomeData['hero']; onOpenTitle: (id: number) => void }): React.JSX.Element | null {
  const [selected, setSelected] = useState<number>()
  const picks = items.slice(0, 5)
  const hero = picks.find((item) => item.id === selected) ?? picks[0]
  if (!hero) return null

  return (
    <section className="cinema-hero cinema-feature">
      <PosterImage key={hero.id} poster={hero.poster} size="huge" alt="" eager
        className="cinema-feature-art" />
      <div className="cinema-feature-shade" />
      <div className="cinema-feature-copy">
        <span className="cinema-eyebrow">В центре внимания</span>
        <h1 className="cinema-feature-title line-clamp-3">{hero.title}</h1>
        <div className="flex flex-wrap gap-1.5">
          {hero.year ? <Chip>{hero.year}</Chip> : null}
          {hero.typeLabel ? <Chip>{hero.typeLabel}</Chip> : null}
          {hero.statusLabel ? <Chip>{hero.statusLabel}</Chip> : null}
          {hero.rating !== null ? <Chip>★ {hero.rating.toFixed(1)}</Chip> : null}
        </div>
        {hero.description ? (
          <p className="line-clamp-3 text-xs leading-relaxed text-zinc-300">{hero.description}</p>
        ) : null}
        <div className="mt-1 flex gap-2">
          <button
            type="button"
            onClick={() => onOpenTitle(hero.id)}
            className="cinema-accent rounded-lg px-4 py-2 text-sm font-semibold transition-colors"
          >
            Смотреть
          </button>
        </div>
      </div>
      {picks.length > 1 ? (
        <div className="cinema-feature-picks" role="group" aria-label="Тайтлы на главной">
          {picks.map((item) => (
            <button key={item.id} type="button" aria-label={item.title} title={item.title}
              aria-pressed={item.id === hero.id} onClick={() => setSelected(item.id)}>
              <PosterImage poster={item.poster} size="small" alt="" className="size-full" />
            </button>
          ))}
        </div>
      ) : null}
    </section>
  )
}

function Chip({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <span className="rounded-full border border-zinc-700 px-2.5 py-0.5 text-[11px] text-zinc-300">{children}</span>
}
