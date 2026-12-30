import { useEffect, useRef, useState } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { TitleCard } from '../components/Cards'
import { ErrorBanner, Skeleton } from '../components/Status'
import { apiCall } from '../lib/api'

type CatalogSort = 'top' | 'rating' | 'year' | 'views'
type CatalogStatus = 'released' | 'ongoing' | 'announcement'

const PAGE_SIZE = 30

const STATUS_OPTIONS: ReadonlyArray<{ value: CatalogStatus; label: string }> = [
  { value: 'ongoing', label: 'Онгоинг' },
  { value: 'released', label: 'Вышел' },
  { value: 'announcement', label: 'Анонс' }
]

const SORT_OPTIONS: ReadonlyArray<{ value: CatalogSort; label: string }> = [
  { value: 'top', label: 'По топу' },
  { value: 'rating', label: 'По рейтингу' },
  { value: 'year', label: 'По году' },
  { value: 'views', label: 'По просмотрам' }
]

const YEARS = Array.from({ length: 37 }, (_, index) => new Date().getFullYear() - index)

interface CatalogPageProps {
  initialGenreId?: number
  initialQuery?: string
  onOpenTitle: (id: number) => void
}

export function CatalogPage({ initialGenreId, initialQuery = '', onOpenTitle }: CatalogPageProps): React.JSX.Element {
  const [query, setQuery] = useState(initialQuery)
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery)
  const [genreIds, setGenreIds] = useState<number[]>(initialGenreId ? [initialGenreId] : [])
  const [type, setType] = useState<string | null>(null)
  const [status, setStatus] = useState<CatalogStatus | null>(null)
  const [year, setYear] = useState<number | null>(null)
  const [sort, setSort] = useState<CatalogSort>('top')

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [query])

  const tooShort = debouncedQuery.length === 1
  const catalog = useInfiniteQuery({
    queryKey: ['catalog', { query: debouncedQuery, genreIds, type, status, year, sort }],
    enabled: !tooShort,
    networkMode: 'always',
    queryFn: ({ pageParam }) =>
      apiCall(
        window.yumiko.catalog.search({
          q: debouncedQuery || undefined,
          genres: genreIds.length ? genreIds : undefined,
          types: type ? [type] : undefined,
          status: status ? [status] : undefined,
          fromYear: year ?? undefined,
          toYear: year ?? undefined,
          sort,
          offset: pageParam,
          limit: PAGE_SIZE
        })
      ),
    initialPageParam: 0,
    getNextPageParam: (lastPage) => (lastPage.hasMore ? lastPage.offset + lastPage.limit : undefined)
  })

  const genres = useQuery({
    queryKey: ['genres'],
    enabled: tooShort || !catalog.isPending,
    networkMode: 'always',
    queryFn: () => apiCall(window.yumiko.catalog.genres()),
    staleTime: 24 * 60 * 60 * 1000
  })

  const sentinel = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const node = sentinel.current
    if (!node) {
      return
    }
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[0]
      if (entry?.isIntersecting && catalog.hasNextPage && !catalog.isFetchingNextPage) {
        void catalog.fetchNextPage()
      }
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [catalog.hasNextPage, catalog.isFetchingNextPage, catalog.fetchNextPage])

  const items = catalog.data?.pages.flatMap((page) => page.items) ?? []

  const toggleGenre = (id: number): void => {
    setGenreIds((current) => (current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]))
  }

  const reset = (): void => {
    setQuery('')
    setDebouncedQuery('')
    setGenreIds([])
    setType(null)
    setStatus(null)
    setYear(null)
    setSort('top')
  }

  const hasFilters = genreIds.length > 0 || type !== null || status !== null || year !== null || query.length > 0 || sort !== 'top'

  return (
    <div className="cinema-page flex flex-col gap-5 overflow-y-auto">
      <header className="flex flex-col gap-1">
        <h1 className="cinema-heading">Каталог</h1>
        <p className="text-sm text-zinc-400">Поиск по названию и фильтры источника</p>
      </header>

      <div className="flex gap-2">
        <div className="relative flex-1">
          <input
            aria-label="Поиск в каталоге"
            maxLength={100}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Поиск по названию — минимум 2 символа"
            className="w-full rounded-lg border border-zinc-800 bg-zinc-900/70 px-4 py-2.5 text-sm text-zinc-100 outline-none placeholder:text-zinc-500 focus:border-zinc-600"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Очистить поиск"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
            >
              ×
            </button>
          ) : null}
        </div>
        <select
          aria-label="Сортировка"
          value={sort}
          onChange={(event) => setSort(event.target.value as CatalogSort)}
          className="rounded-lg border border-zinc-800 bg-zinc-900/70 px-3 text-sm text-zinc-300 outline-none focus:border-zinc-600"
        >
          {SORT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      <div className="cinema-catalog-layout">
        <aside aria-label="Фильтры каталога" className="cinema-panel flex flex-col gap-3 p-3">
          <h2 className="text-sm font-semibold">Фильтры</h2>
          {genres.isError && !genres.data ? <div className="text-xs text-zinc-400">
            Не удалось получить жанры и типы. <button type="button" className="underline" onClick={() => void genres.refetch()}>Повторить</button>
          </div> : null}
          <FilterSection title="Жанры">
            {genres.isPending ? <Skeleton animated={false} className="h-16" /> : null}
            <div className="max-h-[320px] overflow-y-auto pr-1">
              <div className="flex flex-wrap gap-1.5">
                {genres.data?.genres.map((genre) => (
                  <FilterChip
                    key={genre.id}
                    active={genreIds.includes(genre.id)}
                    onClick={() => toggleGenre(genre.id)}
                  >
                    {genre.title}
                  </FilterChip>
                ))}
              </div>
            </div>
          </FilterSection>

          <FilterSection title="Тип">
            <div className="flex flex-wrap gap-1.5">
              {(genres.data?.types ?? []).map((catalogType) => (
                <FilterChip
                  key={catalogType.alias}
                  active={type === catalogType.alias}
                  onClick={() => setType((current) => (current === catalogType.alias ? null : catalogType.alias))}
                >
                  {catalogType.shortname}
                </FilterChip>
              ))}
            </div>
          </FilterSection>

          <FilterSection title="Статус">
            <div className="flex flex-wrap gap-1.5">
              {STATUS_OPTIONS.map((option) => (
                <FilterChip
                  key={option.value}
                  active={status === option.value}
                  onClick={() => setStatus((current) => (current === option.value ? null : option.value))}
                >
                  {option.label}
                </FilterChip>
              ))}
            </div>
          </FilterSection>

          <FilterSection title="Год">
            <select
              aria-label="Год"
              value={year ?? ''}
              onChange={(event) => setYear(event.target.value ? Number(event.target.value) : null)}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-900/70 px-3 py-2 text-sm text-zinc-300 outline-none focus:border-zinc-600"
            >
              <option value="">Любой</option>
              {YEARS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </FilterSection>

          {hasFilters ? (
            <button
              type="button"
              onClick={reset}
              className="rounded-lg border border-zinc-800 px-3 py-2 text-xs text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200"
            >
              Сбросить фильтры
            </button>
          ) : null}
        </aside>

        <section className="flex min-w-0 flex-1 flex-col gap-4">
          {tooShort ? (
            <p className="text-sm text-zinc-500">Введите хотя бы два символа.</p>
          ) : catalog.isPending ? (
            <div className="cinema-card-grid">
              {Array.from({ length: 12 }).map((_, index) => (
                <Skeleton key={index} animated={false} className="aspect-[2/3]" />
              ))}
            </div>
          ) : catalog.isError && items.length === 0 ? (
            <ErrorBanner error={catalog.error} onRetry={() => void catalog.refetch()} />
          ) : items.length === 0 ? (
            <div className="grid flex-1 place-items-center rounded-xl border border-dashed border-zinc-800 px-6 py-16 text-center">
              <div className="flex flex-col items-center gap-3">
                <p className="text-sm text-zinc-300">Ничего не найдено</p>
                <button
                  type="button"
                  onClick={reset}
                  className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
                >
                  Сбросить фильтры
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="cinema-card-grid">
                {items.map((title) => (
                  <TitleCard key={title.id} title={title} onOpen={onOpenTitle} wide />
                ))}
              </div>
              {catalog.isFetchingNextPage ? (
                <div className="cinema-card-grid">
                  {Array.from({ length: 6 }).map((_, index) => (
                    <Skeleton key={index} className="aspect-[2/3]" />
                  ))}
                </div>
              ) : null}
              {catalog.isError && items.length > 0 ? (
                <ErrorBanner error={catalog.error} onRetry={() => void catalog.refetch()} compact />
              ) : null}
              <div ref={sentinel} className="h-1" />
            </>
          )}
        </section>
      </div>
    </div>
  )
}

function FilterSection({ title, children }: { title: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="border-t border-zinc-800 pt-3">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">{title}</h3>
      {children}
    </div>
  )
}

function FilterChip({
  active,
  onClick,
  children
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full border px-2.5 py-1 text-[11px] transition-colors ${
        active
          ? 'cinema-accent border-transparent'
          : 'border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
      }`}
    >
      {children}
    </button>
  )
}
