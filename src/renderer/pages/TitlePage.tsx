import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { DubQuality, LibraryStatus, TitleDetails, TitleEpisodes } from '../../shared/domain'
import type { Settings } from '../../shared/settings'
import { ConfirmAction, type Confirmation } from '../components/CollectionControls'
import { DownloadButton, downloadSize, useDownloads } from '../components/DownloadButton'
import { useLibraryMutation } from '../components/ContinueWatching'
import { PosterImage } from '../components/PosterImage'
import { ErrorBanner, Skeleton, StaleBanner } from '../components/Status'
import { apiCall } from '../lib/api'
import { dubQualityLabel, useDubQualities } from '../lib/dub-quality'
import { formatDuration, formatViews, plural } from '../lib/format'
import { LIBRARY_STATUS_LABELS, LIBRARY_STATUS_ORDER } from '../lib/labels'

interface TitlePageProps {
  id: number
  settings: Settings | null
  onSettings: (settings: Settings) => void
  onDownloads: () => void
  onBack: () => void
  onOpenTitle: (id: number) => void
  onGenre: (id: number) => void
  onPlay: (episodeNumber: number, dub?: string, playerId?: number) => void
}

export function TitlePage({ id, settings, onSettings, onDownloads, onBack, onOpenTitle, onGenre, onPlay }: TitlePageProps): React.JSX.Element {
  const title = useQuery({
    queryKey: ['title', id],
    networkMode: 'always',
    queryFn: () => apiCall(window.yumiko.title.get(id))
  })
  const episodes = useQuery({
    queryKey: ['episodes', id],
    networkMode: 'always',
    queryFn: () => apiCall(window.yumiko.title.episodes(id))
  })
  const library = useQuery({
    queryKey: ['library'],
    networkMode: 'always',
    queryFn: () => apiCall(window.yumiko.library.list())
  })
  const continueQuery = useQuery({
    queryKey: ['continue'],
    networkMode: 'always',
    queryFn: () => apiCall(window.yumiko.progress.continueWatching())
  })
  const libraryMutation = useLibraryMutation()
  const offline = useDownloads().data?.offline ?? false
  const libraryStatus = library.data?.find((entry) => entry.titleId === id)?.status ?? null
  const resume = continueQuery.data?.find((entry) => entry.titleId === id)
  const episodesData = episodes.data?.data
  const dubQualities = useDubQualities(id, resume?.episodeNumber, episodesData, {
    warmup: !episodes.data?.offline,
    useFirstEpisode: true
  })

  if (title.isPending) {
    return <TitleSkeleton onBack={onBack} />
  }

  if (title.isError && !title.data) {
    return (
      <div className="flex flex-col gap-4 px-8 py-7">
        <BackButton onBack={onBack} />
        <ErrorBanner error={title.error} onRetry={() => void title.refetch()} />
      </div>
    )
  }

  const details = title.data?.data
  if (!details) {
    return <TitleSkeleton onBack={onBack} />
  }

  const firstDub = episodes.data?.data.dubs[0]
  const firstPlayer = firstDub?.players[0]
  const firstEpisode = firstPlayer?.episodes[0]
  const startTarget = resume
    ? { episodeNumber: resume.episodeNumber, dub: resume.lastDub ?? undefined, playerId: undefined }
    : firstEpisode
      ? { episodeNumber: Number(firstEpisode.number), dub: firstDub?.name, playerId: firstPlayer?.id }
      : null

  return (
    <div className="cinema-page flex flex-col gap-5 overflow-y-auto">
      <BackButton onBack={onBack} />

      {title.data.stale || title.data.offline || offline ? <StaleBanner offline={title.data.offline || offline} /> : null}

      <TitleHead
        details={details}
        onGenre={onGenre}
        libraryStatus={libraryStatus}
        libraryBusy={libraryMutation.isPending}
        onSetLibraryStatus={(status) => libraryMutation.mutate({ titleId: id, status })}
        canStart={startTarget !== null}
        startLabel={resume ? 'Продолжить' : 'Смотреть'}
        onStart={() => {
          if (startTarget) {
            onPlay(startTarget.episodeNumber, startTarget.dub, startTarget.playerId)
          }
        }}
      />
      {libraryMutation.isError ? <p role="status" className="text-sm text-zinc-400">Не удалось изменить библиотечный статус. Попробуйте ещё раз.</p> : null}

      <EpisodeSection
        titleId={id}
        settings={settings}
        onSettings={onSettings}
        onDownloads={onDownloads}
        episodes={episodes.data?.data}
        dubQualities={dubQualities}
        loading={episodes.isPending}
        error={episodes.error}
        onRetry={() => void episodes.refetch()}
        episodeCount={details.episodes.count}
        onPlay={onPlay}
      />

      {details.viewingOrder.length > 1 ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-base font-semibold text-zinc-100">Порядок просмотра</h2>
          <div className="flex gap-3 overflow-x-auto pb-2">
            {details.viewingOrder.map((item) => (
              <button
                key={`${item.id}-${item.index}`}
                type="button"
                onClick={() => onOpenTitle(item.id)}
                className={`flex w-[180px] shrink-0 flex-col gap-2 text-left ${item.id === details.id ? 'opacity-60' : ''}`}
              >
                <PosterImage poster={item.poster} alt={item.title} className="aspect-[2/3] w-full rounded-lg border border-zinc-800" />
                <div className="flex flex-col gap-0.5">
                  <span className="line-clamp-2 text-xs text-zinc-200">{item.title}</span>
                  <span className="text-[11px] text-zinc-500">
                    {[item.year, item.relation].filter(Boolean).join(' · ')}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  )
}

function BackButton({ onBack }: { onBack: () => void }): React.JSX.Element {
  return (
    <button
      type="button"
      onClick={onBack}
      className="flex w-fit items-center gap-1.5 rounded-lg border border-zinc-800 px-3 py-1.5 text-xs text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200"
    >
      ← Назад
    </button>
  )
}

function TitleHead({
  details,
  onGenre,
  libraryStatus,
  libraryBusy,
  onSetLibraryStatus,
  canStart,
  startLabel,
  onStart
}: {
  details: TitleDetails
  onGenre: (id: number) => void
  libraryStatus: LibraryStatus | null
  libraryBusy: boolean
  onSetLibraryStatus: (status: LibraryStatus | null) => void
  canStart: boolean
  startLabel: string
  onStart: () => void
}): React.JSX.Element {
  const englishTitle = details.otherTitles.find((entry) => /^[\p{Script=Latin}\d\s:!?',.-]+$/u.test(entry))
  const totalMinutes = Math.round(details.durationSeconds / 60)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  const durationLabel =
    details.durationSeconds > 0 ? (hours > 0 ? `${hours} ч ${minutes} мин` : `${minutes} мин`) : '—'

  return (
    <div className="cinema-panel cinema-title-head">
      <PosterImage
        poster={details.poster}
        size="big"
        eager
        alt={details.title}
        className="aspect-[2/3] w-full rounded-xl border border-zinc-800"
      />

      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="cinema-heading wrap-anywhere">{details.title}</h1>
          {englishTitle ? <p className="text-sm text-zinc-500">{englishTitle}</p> : null}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {details.year ? <Chip>{details.year}</Chip> : null}
          {details.typeLabel ? <Chip>{details.typeLabel}</Chip> : null}
          {details.statusLabel ? <Chip>{details.statusLabel}</Chip> : null}
          {details.minAge ? <Chip>{details.minAge}</Chip> : null}
          {details.rating.average !== null ? (
            <Chip accent>★ {details.rating.average.toFixed(1)}</Chip>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {details.genres.map((genre) => (
            <button
              key={genre.id}
              type="button"
              onClick={() => onGenre(genre.id)}
              className="rounded-full border border-zinc-800 px-2.5 py-0.5 text-[11px] text-zinc-400 transition-colors hover:border-zinc-600 hover:text-zinc-200"
            >
              {genre.title}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-x-5 gap-y-2 border-y border-zinc-800 py-2">
          <Stat label="Эпизоды" value={details.episodes.count > 0 ? `${details.episodes.aired} из ${details.episodes.count}` : '—'} />
          <Stat label="Длительность" value={durationLabel} />
          <Stat label="Просмотры" value={details.views > 0 ? formatViews(details.views) : '—'} />
          {details.rating.counters > 0 ? <Stat label="Оценок" value={formatViews(details.rating.counters)} /> : null}
        </div>

        {details.description ? (
          <p className="whitespace-pre-line text-sm leading-relaxed text-zinc-300">{details.description}</p>
        ) : null}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!canStart}
            onClick={onStart}
            className="cinema-accent rounded-lg px-5 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50"
          >
            {startLabel}
          </button>
          <LibraryControl
            status={libraryStatus}
            busy={libraryBusy}
            onChange={onSetLibraryStatus}
          />
        </div>
      </div>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }): React.JSX.Element {
  return (
    <div className="flex flex-col">
      <span className="text-sm font-medium text-zinc-200">{value}</span>
      <span className="text-[11px] text-zinc-500">{label}</span>
    </div>
  )
}

function LibraryControl({
  status,
  busy,
  onChange
}: {
  status: LibraryStatus | null
  busy: boolean
  onChange: (status: LibraryStatus | null) => void
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)

  if (!open) {
    return (
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => setOpen(true)}
          className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-200 transition-colors hover:bg-zinc-800 disabled:opacity-50"
        >
          {status ? `В библиотеке: ${LIBRARY_STATUS_LABELS[status]}` : '+ В библиотеку'}
        </button>
        {status ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirmation({ title: 'Убрать тайтл из библиотеки?',
              detail: 'Позиция и история просмотра сохранятся.', action: 'Убрать', run: () => onChange(null) })}
            className="text-xs text-zinc-500 transition-colors hover:text-red-400 disabled:opacity-50"
          >
            Убрать
          </button>
        ) : null}
        <ConfirmAction request={confirmation} onClose={() => setConfirmation(null)} />
      </div>
    )
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/70 p-1.5">
      {LIBRARY_STATUS_ORDER.map((option) => (
        <button
          key={option}
          type="button"
          disabled={busy}
          onClick={() => {
            onChange(option)
            setOpen(false)
          }}
          className={`rounded-md px-2.5 py-1 text-xs transition-colors disabled:opacity-50 ${
            option === status ? 'cinema-accent' : 'text-zinc-300 hover:bg-zinc-800'
          }`}
        >
          {LIBRARY_STATUS_LABELS[option]}
        </button>
      ))}
      <button
        type="button"
        disabled={busy}
        onClick={() => setOpen(false)}
        className="px-2 text-xs text-zinc-500 hover:text-zinc-300"
      >
        Отмена
      </button>
    </div>
  )
}

function Chip({ children, accent = false }: { children: React.ReactNode; accent?: boolean }): React.JSX.Element {
  return (
    <span
      className={`rounded-full border px-2.5 py-0.5 text-[11px] ${
        accent ? 'cinema-accent border-transparent' : 'border-zinc-700 text-zinc-300'
      }`}
    >
      {children}
    </span>
  )
}

function EpisodeSection({
  titleId,
  settings,
  onSettings,
  onDownloads,
  episodes,
  dubQualities,
  loading,
  error,
  onRetry,
  episodeCount,
  onPlay
}: {
  titleId: number
  settings: Settings | null
  onSettings: (settings: Settings) => void
  onDownloads: () => void
  episodes: TitleEpisodes | undefined
  dubQualities: ReadonlyMap<string, DubQuality>
  loading: boolean
  error: unknown
  onRetry: () => void
  episodeCount: number
  onPlay: (episodeNumber: number, dub?: string, playerId?: number) => void
}): React.JSX.Element {
  const [dubName, setDubName] = useState<string | null>(null)
  const [playerId, setPlayerId] = useState<number | null>(null)
  const downloads = useDownloads().data
  const offline = downloads?.offline ?? false
  const entries = downloads?.entries.filter((entry) => entry.titleId === titleId) ?? []

  useEffect(() => {
    if (!episodes || episodes.dubs.length === 0) {
      return
    }
    const currentDub = episodes.dubs.find((dub) => dub.name === dubName) ?? episodes.dubs[0]
    if (!currentDub) {
      return
    }
    if (currentDub.name !== dubName) {
      setDubName(currentDub.name)
    }
    const players = currentDub.players
    if (!players.some((player) => player.id === playerId)) {
      setPlayerId(players[0]?.id ?? null)
    }
  }, [episodes, dubName, playerId])

  const dub = episodes?.dubs.find((entry) => entry.name === dubName) ?? episodes?.dubs[0]
  const player = dub?.players.find((entry) => entry.id === playerId) ?? dub?.players[0]
  const visibleEpisodes = player?.episodes.slice() ?? []
  const ready = (number: string) => entries.find((entry) => entry.state === 'done' && entry.episodeNumber === Number(number))
  if (offline) visibleEpisodes.sort((a, b) => Number(Boolean(ready(b.number))) - Number(Boolean(ready(a.number))))

  return (
    <section className="cinema-panel flex flex-col gap-3 p-4">
      <div className="flex items-baseline justify-between">
        <h2 className="text-base font-semibold text-zinc-100">Эпизоды</h2>
        {episodeCount > 0 ? (
          <span className="text-xs text-zinc-500">
            {episodeCount} {plural(episodeCount, 'эпизод', 'эпизода', 'эпизодов')}
          </span>
        ) : null}
      </div>

      {loading ? (
        <div className="flex flex-col gap-2">
          {Array.from({ length: 5 }).map((_, index) => (
            <Skeleton key={index} className="h-16" />
          ))}
        </div>
      ) : error && !episodes ? (
        <ErrorBanner error={error} onRetry={onRetry} />
      ) : !episodes || episodes.dubs.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-800 px-5 py-10 text-center text-sm text-zinc-500">
          Источник не отдал эпизоды для этого тайтла
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5">
            {episodes.dubs.map((entry) => (
              <button
                key={entry.name}
                type="button"
                aria-pressed={entry.name === dub?.name}
                onClick={() => setDubName(entry.name)}
                className={`rounded-lg border px-3 py-1.5 text-xs transition-colors ${
                  entry.name === dub?.name
                    ? 'cinema-accent border-transparent'
                    : 'border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                }`}
              >
                {entry.name} · {dubQualityLabel(dubQualities.get(entry.name))}
              </button>
            ))}
          </div>

          {dub && dub.players.length > 1 ? (
            <div className="flex flex-wrap gap-1.5">
              {dub.players.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  aria-pressed={entry.id === player?.id}
                  onClick={() => setPlayerId(entry.id)}
                  className={`rounded-full border px-2.5 py-1 text-[11px] transition-colors ${
                    entry.id === player?.id
                      ? 'border-zinc-600 text-zinc-200'
                      : 'border-zinc-800 text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  {entry.name}
                </button>
              ))}
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            {visibleEpisodes.map((episode) => {
              const local = ready(episode.number)
              const current = entries.find((entry) => entry.episodeNumber === Number(episode.number) && entry.dub === dub?.name)
              return (
              <div
                key={`${episode.videoId}`}
                className="grid grid-cols-[40px_minmax(0,1fr)_auto_auto] items-center gap-3 border-t border-zinc-800 py-2.5"
              >
                <span className="grid size-10 place-items-center rounded-lg bg-zinc-800 text-sm font-semibold text-zinc-200">
                  {episode.number}
                </span>
                <div className="flex min-w-0 flex-col">
                  <span className="text-sm text-zinc-200">Эпизод {episode.number}</span>
                  <span className="text-[11px] text-zinc-500">
                    {player?.name}
                    {episode.duration > 0 ? ` · ${formatDuration(episode.duration)}` : ''}
                  </span>
                  {local ? <span className="text-xs text-zinc-300">Доступен без сети · {downloadSize(local.bytesDone)}</span> : null}
                  {offline && !local ? <span className="text-xs text-zinc-500">Этот эпизод не скачан</span> : null}
                  {current && current.state !== 'done' ? <button type="button" className="w-fit text-xs text-zinc-400" onClick={onDownloads}>
                    {current.state === 'running' && current.segmentsTotal ? `Загрузка: ${Math.floor(100 * current.segmentsDone / current.segmentsTotal)}%` :
                      current.state === 'queued' ? `В очереди (${(downloads?.entries.filter(({ state }) => state === 'queued').indexOf(current) ?? -1) + 1})` :
                        current.state === 'failed' ? 'Ошибка загрузки · Повторить' : 'Открыть загрузки'}
                  </button> : null}
                </div>
                <div className="flex gap-1">
                  {episode.opening ? <Mark label="OP" /> : null}
                  {episode.ending ? <Mark label="ED" /> : null}
                </div>
                <div className="flex gap-2">
                {dub && (player?.id === 3 || player?.id === 4) ? <DownloadButton
                  target={{ titleId, episodeNumber: Number(episode.number), dub: dub.name, playerId: player.id }}
                  settings={settings} onSettings={onSettings} /> : null}
                <button
                  type="button"
                  onClick={() => offline && !local ? onDownloads() : onPlay(Number(episode.number), dub?.name, player?.id)}
                  className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
                >
                  {offline && !local ? 'Открыть загрузки' : 'Смотреть'}
                </button>
                </div>
              </div>
              )
            })}
          </div>
        </>
      )}
    </section>
  )
}

function Mark({ label }: { label: string }): React.JSX.Element {
  return <span className="rounded border border-zinc-700 px-1 py-0.5 text-[10px] text-zinc-500">{label}</span>
}

function TitleSkeleton({ onBack }: { onBack: () => void }): React.JSX.Element {
  return (
    <div className="cinema-page flex flex-col gap-5 overflow-y-auto">
      <BackButton onBack={onBack} />
      <div className="cinema-panel cinema-title-head">
        <Skeleton className="aspect-[2/3]" />
        <div className="flex flex-1 flex-col gap-3">
          <Skeleton className="h-8 w-2/3" />
          <Skeleton className="h-5 w-1/3" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      </div>
    </div>
  )
}
