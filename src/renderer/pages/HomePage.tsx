import { useQuery } from '@tanstack/react-query'
import type { HomeData } from '../../shared/domain'
import { EpisodeCard, OngoingCard, SectionRow, TitleCard } from '../components/Cards'
import { ContinueWatching } from '../components/ContinueWatching'
import { ErrorBanner, Skeleton, StaleBanner } from '../components/Status'
import { EmptyState } from '../components/Page'
import { apiCall } from '../lib/api'
import { posterUrl } from '../lib/poster'

interface HomePageProps {
  onOpenTitle: (id: number) => void
}

export function HomePage({ onOpenTitle }: HomePageProps): React.JSX.Element {
  const home = useQuery({
    queryKey: ['home'],
    queryFn: () => apiCall(window.yumiko.catalog.home())
  })

  const popular = useQuery({
    queryKey: ['catalog', 'popular'],
    queryFn: () => apiCall(window.yumiko.catalog.search({ sort: 'rating', limit: 20, offset: 0 })),
    staleTime: 10 * 60 * 1000
  })

  if (home.isPending) {
    return <HomeSkeleton />
  }

  if (home.isError && !home.data) {
    return (
      <div className="flex flex-col gap-4 px-8 py-7">
        <ErrorBanner error={home.error} onRetry={() => void home.refetch()} />
      </div>
    )
  }

  const distance = home.data?.data
  if (!distance) {
    return <HomeSkeleton />
  }
  const hasFeed = distance.hero !== null || distance.newTitles.length > 0 || distance.newEpisodes.length > 0 || distance.ongoing.length > 0

  return (
    <div className="flex flex-col gap-7 overflow-y-auto px-8 py-7">
      {home.data.stale || home.data.offline ? <StaleBanner offline={home.data.offline} /> : null}
      <Hero home={distance} onOpenTitle={onOpenTitle} />

      <ContinueWatching onOpenTitle={onOpenTitle} />

      {!hasFeed && popular.isSuccess && popular.data.items.length === 0 ? (
        <EmptyState title="На главной пока ничего нет" hint="Попробуйте поискать тайтл в каталоге." />
      ) : null}

      {distance.newTitles.length > 0 ? (
        <SectionRow title="Новинки">
          {distance.newTitles.map((title) => (
            <TitleCard key={title.id} title={title} onOpen={onOpenTitle} />
          ))}
        </SectionRow>
      ) : null}

      {distance.newEpisodes.length > 0 ? (
        <SectionRow title="Новые эпизоды">
          {distance.newEpisodes.map((episode) => (
            <EpisodeCard key={episode.videoId} episode={episode} onOpen={onOpenTitle} />
          ))}
        </SectionRow>
      ) : null}

      {distance.ongoing.length > 0 ? (
        <SectionRow title="Онгоинги">
          {distance.ongoing.map((item) => (
            <OngoingCard key={item.title.id} item={item} onOpen={onOpenTitle} />
          ))}
        </SectionRow>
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

function Hero({ home, onOpenTitle }: { home: HomeData; onOpenTitle: (id: number) => void }): React.JSX.Element {
  const hero = home.hero[0]
  if (!hero) {
    return (
      <div className="grid h-[260px] place-items-center rounded-xl border border-zinc-800 bg-zinc-900/40 text-sm text-zinc-500">
        Источник не вернул тайтлы для главной
      </div>
    )
  }

  return (
    <section className="relative h-[280px] overflow-hidden rounded-xl border border-zinc-800">
      <img src={posterUrl(hero.poster.huge)} alt="" className="absolute inset-0 size-full object-cover object-[center_20%]" />
      <div className="absolute inset-0 bg-gradient-to-r from-zinc-950 via-zinc-950/80 to-transparent" />
      <div className="absolute inset-0 bg-gradient-to-t from-zinc-950/90 via-transparent to-transparent" />
      <div className="relative flex h-full max-w-[560px] flex-col justify-end gap-2 p-7">
        <h1 className="text-2xl font-semibold leading-tight text-zinc-50">{hero.title}</h1>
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
            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-500"
          >
            Смотреть
          </button>
        </div>
      </div>
    </section>
  )
}

function Chip({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <span className="rounded-full border border-zinc-700 px-2.5 py-0.5 text-[11px] text-zinc-300">{children}</span>
}

function HomeSkeleton(): React.JSX.Element {
  return (
    <div className="flex flex-col gap-7 px-8 py-7">
      <Skeleton className="h-[280px] w-full" />
      {[0, 1].map((row) => (
        <div key={row} className="flex flex-col gap-3">
          <Skeleton className="h-5 w-32" />
          <div className="flex gap-3 overflow-hidden">
            {Array.from({ length: 7 }).map((_, index) => (
              <Skeleton key={index} className="h-[225px] w-[150px] shrink-0" />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
