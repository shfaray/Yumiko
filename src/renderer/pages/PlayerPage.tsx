import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import Hls from 'hls.js'
import type { DubQuality, ResolvedStream, StreamQuality, TitleEpisodes } from '../../shared/domain'
import type { Settings } from '../../shared/settings'
import { apiCall, errorMessage } from '../lib/api'
import { dubQualityLabel, useDubQualities } from '../lib/dub-quality'
import { formatDuration } from '../lib/format'
import { DownloadButton } from '../components/DownloadButton'

interface PlayerPageProps {
  titleId: number
  episodeNumber: number
  dub?: string
  playerId?: number
  downloadId?: string
  onDownloads: () => void
  settings: Settings | null
  onSettings: (settings: Settings) => void
  onExit: () => void
  onPlay: (episodeNumber: number, dub?: string, playerId?: number) => void
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const
const CONTROLS_TIMEOUT_MS = 3000
const VOLUME_KEY = 'yumiko.player.volume'
const RATE_KEY = 'yumiko.player.rate'

function readNumber(key: string, fallback: number): number {
  const raw = localStorage.getItem(key)
  const parsed = raw === null ? Number.NaN : Number(raw)
  return Number.isFinite(parsed) ? parsed : fallback
}

function qualityLabel(quality: StreamQuality): string {
  return quality.declared ? `≈${quality.label}` : quality.label
}

function highestQualityLabel(qualities: StreamQuality[]): string {
  let best: StreamQuality | undefined
  for (const quality of qualities) {
    if ((quality.height ?? 0) > (best?.height ?? 0)) {
      best = quality
    }
  }
  return best?.height ? dubQualityLabel({ height: best.height, declared: best.declared }) : '—'
}

export function PlayerPage({
  titleId,
  episodeNumber,
  dub,
  playerId,
  downloadId,
  onDownloads,
  settings,
  onSettings,
  onExit,
  onPlay
}: PlayerPageProps): React.JSX.Element {
  const titleQuery = useQuery({
    queryKey: ['title', titleId],
    networkMode: 'always',
    queryFn: () => apiCall(window.yumiko.title.get(titleId))
  })
  const episodesQuery = useQuery({
    queryKey: ['episodes', titleId],
    networkMode: 'always',
    queryFn: () => apiCall(window.yumiko.title.episodes(titleId))
  })
  const progressQuery = useQuery({
    queryKey: ['progress', titleId, episodeNumber],
    networkMode: 'always',
    queryFn: () => apiCall(window.yumiko.progress.get(titleId, episodeNumber))
  })

  const [stream, setStream] = useState<ResolvedStream | null>(null)
  const [resolving, setResolving] = useState(true)
  const [playbackError, setPlaybackError] = useState<string | null>(null)
  const [resumeFrom, setResumeFrom] = useState(0)
  const [showResume, setShowResume] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [buffering, setBuffering] = useState(false)
  const [pipError, setPipError] = useState(false)
  const [volume, setVolume] = useState(() => readNumber(VOLUME_KEY, 1))
  const [muted, setMuted] = useState(false)
  const [rate, setRate] = useState(() => readNumber(RATE_KEY, 1))
  const [levels, setLevels] = useState<{ index: number; height: number; label: string }[]>([])
  const [currentLevel, setCurrentLevel] = useState(-1)
  const [buffered, setBuffered] = useState(0)
  const [controlsVisible, setControlsVisible] = useState(true)
  const [menu, setMenu] = useState<'quality' | 'speed' | 'subtitle' | 'dub' | null>(null)
  const [subtitle, setSubtitle] = useState('off')
  const [ended, setEnded] = useState(false)
  const [nextCountdown, setNextCountdown] = useState<number | null>(null)

  const videoRef = useRef<HTMLVideoElement | null>(null)
  const hlsRef = useRef<Hls | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const resumeApplied = useRef(false)
  const resumeOverride = useRef<number | null>(null)
  const expiredRetry = useRef(false)
  const requestId = useRef(0)
  const resolveRef = useRef<() => void>(() => undefined)

  const details = titleQuery.data?.data
  const episodes = episodesQuery.data?.data
  const dubQualities = useDubQualities(titleId, episodeNumber, episodes)
  const resumeAt = progressQuery.data && !progressQuery.data.completed ? progressQuery.data.positionSeconds : 0
  const currentEpisode = useMemo(
    () => findEpisode(episodes, stream?.ok ? stream.dub : dub, stream?.ok ? stream.playerId : playerId, episodeNumber),
    [episodes, stream, dub, playerId, episodeNumber]
  )
  const nextEpisode = useMemo(
    () => findNextEpisode(episodes, stream?.ok ? stream.dub : dub, stream?.ok ? stream.playerId : playerId, episodeNumber),
    [episodes, stream, dub, playerId, episodeNumber]
  )

  const resolveStream = useCallback(async () => {
    const id = requestId.current + 1
    requestId.current = id
    setResolving(true)
    setBuffering(false)
    setPipError(false)
    setPlaybackError(null)
    setEnded(false)
    setNextCountdown(null)
    try {
      const result = await apiCall(window.yumiko.stream.resolve({ titleId, episodeNumber, dub, playerId, downloadId }))
      if (requestId.current !== id) {
        return
      }
      setStream(result)
    } catch (error) {
      if (requestId.current === id) {
        setPlaybackError(errorMessage(error))
        setStream(null)
      }
    } finally {
      if (requestId.current === id) {
        setResolving(false)
      }
    }
  }, [titleId, episodeNumber, dub, playerId, downloadId])

  resolveRef.current = () => {
    void resolveStream()
  }

  useEffect(() => {
    void resolveStream()
    return () => {
      requestId.current += 1
      void window.yumiko.stream.close()
    }
  }, [resolveStream])

  const saveProgress = useCallback(() => {
    const video = videoRef.current
    if (!video || !Number.isFinite(video.duration) || video.duration <= 0) {
      return
    }
    const position = video.currentTime
    if (position <= 0 && !video.ended) {
      return
    }
    void window.yumiko.progress.save({
      titleId,
      episodeNumber,
      positionSeconds: video.ended ? video.duration : position,
      durationSeconds: video.duration,
      dub: stream?.ok ? stream.dub : undefined,
      playerId: stream?.ok && stream.playerId > 0 ? stream.playerId : undefined
    })
  }, [titleId, episodeNumber, stream])

  useEffect(() => {
    const timer = setInterval(saveProgress, 5000)
    const onUnload = (): void => saveProgress()
    window.addEventListener('beforeunload', onUnload)
    return () => {
      clearInterval(timer)
      window.removeEventListener('beforeunload', onUnload)
      saveProgress()
    }
  }, [saveProgress])

  // Подключаем hls.js к непрозрачному локальному URL.
  useEffect(() => {
    const video = videoRef.current
    if (!video || !stream?.ok) {
      return
    }

    setPlaybackError(null)
    setLevels([])
    setCurrentLevel(-1)
    resumeApplied.current = false

    const applyLevels = (hls: Hls): void => {
      const nextLevels = hls.levels.map((level, index) => {
        const quality = stream.qualities[index]
        const height = level.height || quality?.height || 0
        return {
          index,
          height,
          label: quality ? qualityLabel(quality) : height ? `${height}p` : `Уровень ${index + 1}`
        }
      })
      setLevels(nextLevels)

      const desired = Number((settings?.defaultQuality ?? '720p').replace('p', ''))
      const under = nextLevels.filter((level) => level.height > 0 && level.height <= desired)
      const target = under.at(-1) ?? nextLevels.find((level) => level.height > 0) ?? nextLevels[0]
      if (target) {
        hls.startLevel = target.index
      }
    }

    const attach = (): void => {
      const hls = new Hls({
        enableWorker: true,
        backBufferLength: 60,
        maxBufferLength: 30
      })
      hlsRef.current = hls
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        applyLevels(hls)
        void video.play().catch(() => undefined)
      })
      hls.on(Hls.Events.FRAG_LOADED, () => {
        // Поток снова играет — будущее протухание снова заслуживает перерезолва.
        expiredRetry.current = false
      })
      hls.on(Hls.Events.LEVEL_SWITCHED, (_event, data) => {
        setCurrentLevel(data.level)
        // Декодер пару секунд показывает прежний кадр — перечитываем высоту позже.
        setTimeout(() => {
          const actualHeight = video.videoHeight
          if (actualHeight <= 0) {
            return
          }
          setLevels((previous) =>
            previous.map((level) => (level.index === data.level ? { ...level, label: `${actualHeight}p` } : level))
          )
        }, 1800)
      })
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal) {
          return
        }
        if (data.response?.code === 403) {
          resumeOverride.current = video.currentTime
          saveProgress()
          if (!expiredRetry.current) {
            expiredRetry.current = true
            resolveRef.current()
            return
          }
          setPlaybackError('Ссылка на поток устарела. Попробуйте другую озвучку или повторите.')
          return
        }
        setPlaybackError(
          data.type === Hls.ErrorTypes.NETWORK_ERROR ? 'Нет сети. Проверьте соединение и повторите.' : 'Этот поток нельзя воспроизвести'
        )
      })
      hls.loadSource(stream.url)
      hls.attachMedia(video)
    }

    const onLocalError = (): void => setPlaybackError('Не удалось открыть сохранённый эпизод')
    if (stream.kind === 'mp4') {
      video.addEventListener('error', onLocalError)
      video.src = stream.url
      void video.play().catch(() => undefined)
    } else if (Hls.isSupported()) {
      attach()
    } else {
      video.src = stream.url
    }

    return () => {
      video.removeEventListener('error', onLocalError)
      hlsRef.current?.destroy()
      hlsRef.current = null
      video.removeAttribute('src')
      video.load()
    }
  }, [stream, settings?.defaultQuality, saveProgress])

  // Восстановление позиции и громкости.
  useEffect(() => {
    const video = videoRef.current
    if (!video) {
      return
    }
    video.volume = volume
    video.muted = muted
    const onLoaded = (): void => {
      setDuration(video.duration)
      video.playbackRate = rate
    }
    if (video.readyState >= 1) {
      onLoaded()
    }
    video.addEventListener('loadedmetadata', onLoaded)
    return () => video.removeEventListener('loadedmetadata', onLoaded)
  }, [volume, muted, rate])

  // Возобновление с позиции: ждём и метаданные, и сохранённый прогресс.
  useEffect(() => {
    const video = videoRef.current
    if (!video || resumeApplied.current || progressQuery.isPending) {
      return
    }
    if (!Number.isFinite(video.duration) || video.duration <= 0) {
      return
    }
    resumeApplied.current = true
    const target = resumeOverride.current ?? resumeAt
    resumeOverride.current = null
    if (target > 5 && target < video.duration - 10) {
      video.currentTime = target
      setResumeFrom(target)
      setShowResume(true)
      setTimeout(() => setShowResume(false), 8000)
    }
  }, [resumeAt, duration, progressQuery.isPending, stream])

  useEffect(() => {
    const video = videoRef.current
    if (video) {
      video.volume = volume
      localStorage.setItem(VOLUME_KEY, String(volume))
    }
  }, [volume])

  useEffect(() => {
    const video = videoRef.current
    if (video) {
      video.muted = muted
    }
  }, [muted])

  useEffect(() => {
    const video = videoRef.current
    if (video) {
      video.playbackRate = rate
      localStorage.setItem(RATE_KEY, String(rate))
    }
  }, [rate])

  useEffect(() => {
    const video = videoRef.current
    if (!video) {
      return
    }
    const tracks = video.textTracks
    for (let index = 0; index < tracks.length; index += 1) {
      const track = tracks[index]
      if (!track) {
        continue
      }
      const id = stream?.ok ? stream.subtitles[index]?.id : undefined
      track.mode = id !== undefined && id === subtitle ? 'showing' : 'disabled'
    }
  }, [subtitle, stream])

  // Прогресс, буфер, пауза и завершение.
  useEffect(() => {
    const video = videoRef.current
    if (!video) {
      return
    }
    const onTime = (): void => {
      setCurrentTime(video.currentTime)
      if (video.buffered.length > 0) {
        setBuffered(video.buffered.end(video.buffered.length - 1))
      }
    }
    const onPlay = (): void => {
      setPlaying(true)
      setEnded(false)
    }
    const onPause = (): void => {
      setPlaying(false)
      setBuffering(false)
      saveProgress()
    }
    const onWaiting = (): void => setBuffering(!video.paused && !video.ended)
    const onPlaying = (): void => setBuffering(false)
    const onSeeked = (): void => saveProgress()
    const onEnded = (): void => {
      setPlaying(false)
      setEnded(true)
      saveProgress()
      if (settings?.autoplayNext && nextEpisode) {
        setNextCountdown(10)
      }
    }
    const onProgress = (): void => {
      if (video.buffered.length > 0) {
        setBuffered(video.buffered.end(video.buffered.length - 1))
      }
    }

    video.addEventListener('timeupdate', onTime)
    video.addEventListener('play', onPlay)
    video.addEventListener('pause', onPause)
    video.addEventListener('waiting', onWaiting)
    video.addEventListener('playing', onPlaying)
    video.addEventListener('seeked', onSeeked)
    video.addEventListener('ended', onEnded)
    video.addEventListener('progress', onProgress)
    return () => {
      video.removeEventListener('timeupdate', onTime)
      video.removeEventListener('play', onPlay)
      video.removeEventListener('pause', onPause)
      video.removeEventListener('waiting', onWaiting)
      video.removeEventListener('playing', onPlaying)
      video.removeEventListener('seeked', onSeeked)
      video.removeEventListener('ended', onEnded)
      video.removeEventListener('progress', onProgress)
    }
  }, [saveProgress, settings?.autoplayNext, nextEpisode])

  useEffect(() => {
    if (nextCountdown === null) {
      return
    }
    if (nextCountdown <= 0) {
      if (nextEpisode) {
        onPlay(Number(nextEpisode.number), stream?.ok ? stream.dub : dub, stream?.ok ? stream.playerId : playerId)
      }
      return
    }
    const timer = setTimeout(() => setNextCountdown(nextCountdown - 1), 1000)
    return () => clearTimeout(timer)
  }, [nextCountdown, nextEpisode, onPlay, stream, dub, playerId])

  const showControls = useCallback(() => {
    setControlsVisible(true)
    if (hideTimer.current) {
      clearTimeout(hideTimer.current)
    }
    if (!menu && !ended && playing) {
      hideTimer.current = setTimeout(() => setControlsVisible(false), CONTROLS_TIMEOUT_MS)
    }
  }, [menu, ended, playing])

  useEffect(() => {
    showControls()
    return () => {
      if (hideTimer.current) {
        clearTimeout(hideTimer.current)
      }
    }
  }, [showControls])

  const togglePlay = useCallback(() => {
    const video = videoRef.current
    if (!video) {
      return
    }
    if (video.paused) {
      void video.play().catch(() => undefined)
    } else {
      video.pause()
    }
  }, [])

  const seekBy = useCallback((delta: number) => {
    const video = videoRef.current
    if (!video) {
      return
    }
    video.currentTime = Math.min(Math.max(0, video.currentTime + delta), video.duration || 0)
  }, [])

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen()
    } else {
      void containerRef.current?.requestFullscreen().catch(() => undefined)
    }
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey ||
        document.querySelector('dialog[open]') || target?.isContentEditable || target?.closest('input, textarea, select')) {
        return
      }
      const key = event.key.toLowerCase()
      if (key === ' ' && target?.closest('button')) return
      showControls()
      if ((key === ' ' || key === 'k') && !event.repeat) {
        event.preventDefault()
        togglePlay()
      } else if (key === 'ArrowLeft') {
        event.preventDefault()
        seekBy(-5)
      } else if (key === 'ArrowRight') {
        event.preventDefault()
        seekBy(5)
      } else if (key === 'ArrowUp') {
        event.preventDefault()
        setVolume((value) => Math.min(1, Number((value + 0.1).toFixed(2))))
      } else if (key === 'ArrowDown') {
        event.preventDefault()
        setVolume((value) => Math.max(0, Number((value - 0.1).toFixed(2))))
      } else if (key === 'm' && !event.repeat) {
        setMuted((value) => !value)
      } else if (key === 'f' && !event.repeat) {
        toggleFullscreen()
      } else if (key === 'c' && !event.repeat) {
        setSubtitle((value) => (value === 'off' ? stream?.ok ? stream.subtitles[0]?.id ?? 'off' : 'off' : 'off'))
      } else if (key === ',' || key === '.') {
        const video = videoRef.current
        if (video?.paused && Number.isFinite(video.duration)) {
          event.preventDefault()
          // Chromium не предоставляет точный переход к соседнему кадру для всех потоков.
          seekBy((key === ',' ? -1 : 1) / 24)
        }
      } else if (key === 'escape' && !event.repeat) {
        if (document.fullscreenElement) {
          void document.exitFullscreen()
        } else {
          onExit()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [togglePlay, seekBy, toggleFullscreen, onExit, showControls, stream])

  const skipMark = useMemo(() => {
    if (!currentEpisode) {
      return null
    }
    if (currentEpisode.opening && inMark(currentTime, currentEpisode.opening)) {
      return { kind: 'opening' as const, mark: currentEpisode.opening }
    }
    if (currentEpisode.ending && inMark(currentTime, currentEpisode.ending)) {
      return { kind: 'ending' as const, mark: currentEpisode.ending }
    }
    return null
  }, [currentEpisode, currentTime])

  useEffect(() => {
    if (skipMark && settings?.autoSkipOpening) {
      const video = videoRef.current
      if (video) {
        video.currentTime = skipMark.mark.time + skipMark.mark.length
      }
    }
  }, [skipMark, settings?.autoSkipOpening])

  const dubs = episodes?.dubs ?? []
  const title = details?.title ?? 'Эпизод'
  const subtitleTracks = stream?.ok ? stream.subtitles : []
  const qualityMenuOpen = menu === 'quality'
  const marks = currentEpisode
    ? [currentEpisode.opening, currentEpisode.ending].filter((mark): mark is { time: number; length: number } => Boolean(mark))
    : []

  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0
  const bufferedPercent = duration > 0 ? (buffered / duration) * 100 : 0

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-50 flex flex-col bg-black text-white"
      onMouseMove={showControls}
      onClick={() => {
        if (menu) {
          setMenu(null)
        }
      }}
    >
      <video
        ref={videoRef}
        className="absolute inset-0 size-full bg-black"
        playsInline
        onClick={(event) => {
          event.stopPropagation()
          if (menu) {
            setMenu(null)
            return
          }
          togglePlay()
        }}
        onDoubleClick={toggleFullscreen}
        crossOrigin={stream?.ok && stream.kind === 'mp4' ? undefined : 'anonymous'}
      >
        {subtitleTracks.map((track) => (
          <track
            key={track.id}
            kind="subtitles"
            src={track.url}
            srcLang={track.language ?? 'ru'}
            label={track.label}
          />
        ))}
      </video>

      {resolving ? (
        <StatusScreen title="Готовим поток…" subtitle="Соединяемся с хостинг-плеером" spinner />
      ) : null}
      {buffering && !resolving && !playbackError ? (
        <div role="status" className="pointer-events-none absolute inset-0 grid place-items-center text-sm">
          <span className="rounded-lg bg-black/75 px-4 py-2">Буферизация…</span>
        </div>
      ) : null}
      {pipError ? (
        <div role="status" className="absolute right-4 top-20 z-30 flex gap-3 rounded-lg bg-zinc-900 px-4 py-2 text-sm">
          Картинка в картинке недоступна
          <button type="button" onClick={() => setPipError(false)}>Закрыть</button>
        </div>
      ) : null}

      {!resolving && stream && !stream.ok && (stream.reason === 'offline' || stream.reason === 'not_found') ? (
        <StatusScreen title={stream.reason === 'offline' ? 'Этот эпизод не скачан' : 'Загрузка недоступна'}
          subtitle="Сохранённые эпизоды доступны без сети."
          actions={<button type="button" onClick={onDownloads}>Открыть загрузки</button>} />
      ) : null}

      {!resolving && stream && !stream.ok && stream.reason !== 'offline' && stream.reason !== 'not_found' ? (
        <NoStreamScreen
          dubs={dubs.map((entry) => entry.name)}
          dubQualities={dubQualities}
          tried={stream.tried}
          onRetry={() => void resolveStream()}
          onPick={(name) => {
            requestId.current += 1
            onPlay(episodeNumber, name, playerId)
          }}
          onBack={onExit}
        />
      ) : null}

      {playbackError ? (
        <StatusScreen
          title={playbackError}
          subtitle="Поток можно попробовать получить заново или выбрать другую озвучку"
          actions={
            <>
              <button type="button" className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium" onClick={() => void resolveStream()}>
                Повторить
              </button>
              <button type="button" className="rounded-lg border border-zinc-600 px-4 py-2 text-sm" onClick={onExit}>
                К тайтлу
              </button>
            </>
          }
        />
      ) : null}

      {!resolving && stream?.ok ? (
        <>
          <TopBar
            title={title}
            subtitle={
              currentEpisode
                ? `Эпизод ${currentEpisode.number}${stream.dub ? ` · ${stream.dub}` : ''} · ${stream.player}`
                : `Эпизод ${episodeNumber}`
            }
            visible={controlsVisible}
            onBack={() => {
              saveProgress()
              onExit()
            }}
          />

          {showResume ? (
            <div className="absolute right-6 top-20 z-20 flex items-center gap-3 rounded-lg bg-black/70 px-3 py-2 text-xs backdrop-blur">
              <span>Возобновлено с {formatDuration(resumeFrom)}</span>
              <button
                type="button"
                className="text-red-400 hover:text-red-300"
                onClick={() => {
                  if (videoRef.current) {
                    videoRef.current.currentTime = 0
                  }
                  setShowResume(false)
                }}
              >
                С начала
              </button>
            </div>
          ) : null}

          {!playing && !ended ? (
            <button
              type="button"
              aria-label="Воспроизвести"
              onClick={togglePlay}
              className="absolute left-1/2 top-1/2 z-10 grid size-20 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-black/50 text-3xl backdrop-blur transition-transform hover:scale-105"
            >
              ▶
            </button>
          ) : null}

          {skipMark ? (
            <button
              type="button"
              onClick={() => {
                if (videoRef.current) {
                  videoRef.current.currentTime = skipMark.mark.time + skipMark.mark.length
                }
              }}
              className="absolute bottom-32 right-6 z-20 rounded-lg border border-zinc-500 bg-black/75 px-4 py-2 text-sm backdrop-blur hover:border-white"
            >
              Пропустить {skipMark.kind === 'opening' ? 'заставку' : 'концовку'}
            </button>
          ) : null}

          {ended ? (
            <div className="absolute inset-0 z-30 grid place-items-center bg-black/70">
              <div className="flex w-[360px] flex-col items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-950/95 p-6 text-center">
                <span className="text-base font-medium">
                  {nextEpisode ? 'Следующий эпизод' : 'Это был последний эпизод'}
                </span>
                {nextEpisode && nextCountdown !== null ? (
                  <span className="text-sm text-zinc-400">Через {nextCountdown} с</span>
                ) : null}
                <div className="flex gap-2">
                  {nextEpisode ? (
                    <button
                      type="button"
                      className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium"
                      onClick={() => onPlay(Number(nextEpisode.number), stream.dub, stream.playerId)}
                    >
                      Смотреть сейчас
                    </button>
                  ) : (
                    <button type="button" className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium" onClick={onExit}>
                      К тайтлу
                    </button>
                  )}
                  {nextEpisode ? (
                    <button
                      type="button"
                      className="rounded-lg border border-zinc-700 px-4 py-2 text-sm"
                      onClick={() => {
                        setNextCountdown(null)
                        setEnded(false)
                      }}
                    >
                      {nextCountdown === null ? 'Остаться' : 'Отмена'}
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}

          <div
            className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/95 via-black/60 to-transparent px-6 pb-4 pt-16 transition-opacity ${
              controlsVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
            }`}
          >
            <Timeline
              currentTime={currentTime}
              duration={duration}
              progressPercent={progressPercent}
              bufferedPercent={bufferedPercent}
              marks={marks}
              onSeek={(time) => {
                if (videoRef.current) {
                  videoRef.current.currentTime = time
                }
              }}
            />

            <div className="mt-2 flex items-center gap-3">
              <IconButton label={playing ? 'Пауза' : 'Воспроизвести'} onClick={togglePlay}>
                {playing ? '❚❚' : '▶'}
              </IconButton>
              <IconButton label="Назад на 5 секунд" onClick={() => seekBy(-5)}>
                ⏪
              </IconButton>
              <IconButton label="Вперёд на 5 секунд" onClick={() => seekBy(5)}>
                ⏩
              </IconButton>
              <VolumeControl volume={volume} muted={muted} onChange={setVolume} onToggleMute={() => setMuted((value) => !value)} />
              <span className="ml-1 text-xs text-zinc-300">
                {formatDuration(currentTime)} / {formatDuration(duration)}
              </span>

              <div className="ml-auto flex items-center gap-2" onClick={(event) => event.stopPropagation()}>
                {levels.length > 1 ? (
                  <MenuButton
                    label={currentLevel >= 0 ? levels.find((level) => level.index === currentLevel)?.label ?? 'Авто' : 'Авто'}
                    open={qualityMenuOpen}
                    onClick={() => setMenu(qualityMenuOpen ? null : 'quality')}
                  >
                    <MenuPanel open={qualityMenuOpen}>
                      <MenuOption
                        active={currentLevel === -1}
                        onClick={() => {
                          if (hlsRef.current) {
                            hlsRef.current.currentLevel = -1
                          }
                          setMenu(null)
                        }}
                      >
                        Авто
                      </MenuOption>
                      {levels.map((level) => (
                        <MenuOption
                          key={level.index}
                          active={currentLevel === level.index}
                          onClick={() => {
                            if (hlsRef.current) {
                              hlsRef.current.currentLevel = level.index
                            }
                            setMenu(null)
                          }}
                        >
                          {level.label}
                        </MenuOption>
                      ))}
                    </MenuPanel>
                  </MenuButton>
                ) : null}

                <MenuButton
                  label={`${rate}×`}
                  open={menu === 'speed'}
                  onClick={() => setMenu(menu === 'speed' ? null : 'speed')}
                >
                  <MenuPanel open={menu === 'speed'}>
                    {SPEEDS.map((speed) => (
                      <MenuOption
                        key={speed}
                        active={speed === rate}
                        onClick={() => {
                          setRate(speed)
                          setMenu(null)
                        }}
                      >
                        {speed}×
                      </MenuOption>
                    ))}
                  </MenuPanel>
                </MenuButton>

                {subtitleTracks.length > 0 ? (
                  <MenuButton
                    label={subtitle === 'off' ? 'Субтитры' : subtitleTracks.find((track) => track.id === subtitle)?.label ?? 'Субтитры'}
                    open={menu === 'subtitle'}
                    onClick={() => setMenu(menu === 'subtitle' ? null : 'subtitle')}
                  >
                    <MenuPanel open={menu === 'subtitle'}>
                      <MenuOption
                        active={subtitle === 'off'}
                        onClick={() => {
                          setSubtitle('off')
                          setMenu(null)
                        }}
                      >
                        Выкл
                      </MenuOption>
                      {subtitleTracks.map((track) => (
                        <MenuOption
                          key={track.id}
                          active={subtitle === track.id}
                          onClick={() => {
                            setSubtitle(track.id)
                            setMenu(null)
                          }}
                        >
                          {track.label}
                        </MenuOption>
                      ))}
                    </MenuPanel>
                  </MenuButton>
                ) : null}

                {stream.kind === 'hls' ? <DownloadButton target={{ titleId, episodeNumber, dub: stream.dub, playerId: stream.playerId }}
                  settings={settings} onSettings={onSettings} /> : null}

                {stream.kind === 'hls' && dubs.length > 1 ? (
                  <MenuButton
                    label={stream.dub}
                    open={menu === 'dub'}
                    onClick={() => setMenu(menu === 'dub' ? null : 'dub')}
                  >
                    <MenuPanel open={menu === 'dub'}>
                      {dubs.map((entry) => (
                        <MenuOption
                          key={entry.name}
                          active={entry.name === stream.dub}
                          onClick={() => {
                            saveProgress()
                            onPlay(episodeNumber, entry.name, undefined)
                          }}
                        >
                          {entry.name} · {entry.name === stream.dub
                            ? highestQualityLabel(stream.qualities)
                            : dubQualityLabel(dubQualities.get(entry.name))}
                        </MenuOption>
                      ))}
                    </MenuPanel>
                  </MenuButton>
                ) : null}

                {document.pictureInPictureEnabled ? (
                  <IconButton label="Картинка в картинке" onClick={() => {
                    setPipError(false)
                    void togglePiP(videoRef.current).catch(() => setPipError(true))
                  }}>⧉</IconButton>
                ) : null}
                <IconButton label="Полный экран" onClick={toggleFullscreen}>
                  ⛶
                </IconButton>
              </div>
            </div>
          </div>
        </>
      ) : null}
    </div>
  )
}

function findEpisode(
  episodes: TitleEpisodes | undefined,
  dub: string | undefined,
  playerId: number | undefined,
  episodeNumber: number
): TitleEpisodes['dubs'][number]['players'][number]['episodes'][number] | null {
  if (!episodes) {
    return null
  }
  const dubGroup = dub ? episodes.dubs.find((entry) => entry.name === dub) : episodes.dubs[0]
  if (!dubGroup) {
    return null
  }
  const player = playerId ? dubGroup.players.find((entry) => entry.id === playerId) : dubGroup.players[0]
  return player?.episodes.find((entry) => Number(entry.number) === episodeNumber) ?? null
}

function findNextEpisode(
  episodes: TitleEpisodes | undefined,
  dub: string | undefined,
  playerId: number | undefined,
  episodeNumber: number
): TitleEpisodes['dubs'][number]['players'][number]['episodes'][number] | null {
  if (!episodes) {
    return null
  }
  const dubGroup = dub ? episodes.dubs.find((entry) => entry.name === dub) : episodes.dubs[0]
  if (!dubGroup) {
    return null
  }
  const player = playerId ? dubGroup.players.find((entry) => entry.id === playerId) : dubGroup.players[0]
  if (!player) {
    return null
  }
  return player.episodes.find((entry) => Number(entry.number) === episodeNumber + 1) ?? null
}

function inMark(time: number, mark: { time: number; length: number }): boolean {
  return time >= mark.time && time < mark.time + mark.length
}

async function togglePiP(video: HTMLVideoElement | null): Promise<void> {
  if (!video || !document.pictureInPictureEnabled) {
    return
  }
  if (document.pictureInPictureElement) {
    await document.exitPictureInPicture()
  } else {
    await video.requestPictureInPicture()
  }
}

function Timeline({
  currentTime,
  duration,
  progressPercent,
  bufferedPercent,
  marks,
  onSeek
}: {
  currentTime: number
  duration: number
  progressPercent: number
  bufferedPercent: number
  marks: { time: number; length: number }[]
  onSeek: (time: number) => void
}): React.JSX.Element {
  const [hover, setHover] = useState<{ x: number; time: number } | null>(null)

  return (
    <div
      className="group relative h-6 cursor-pointer"
      onMouseMove={(event) => {
        const rect = event.currentTarget.getBoundingClientRect()
        const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
        setHover({ x: ratio * 100, time: ratio * duration })
      }}
      onMouseLeave={() => setHover(null)}
      onClick={(event) => {
        const rect = event.currentTarget.getBoundingClientRect()
        const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
        onSeek(ratio * duration)
      }}
    >
      <div className="absolute top-1/2 h-1 w-full -translate-y-1/2 rounded-full bg-zinc-700">
        <div className="h-full rounded-full bg-zinc-500" style={{ width: `${bufferedPercent}%` }} />
        {marks.map((mark) =>
          duration > 0 ? (
            <div
              key={`${mark.time}-${mark.length}`}
              className="absolute top-0 h-full bg-amber-500/80"
              style={{ left: `${(mark.time / duration) * 100}%`, width: `${Math.max(0.4, (mark.length / duration) * 100)}%` }}
            />
          ) : null
        )}
        <div className="absolute top-0 h-full rounded-full bg-red-600" style={{ width: `${progressPercent}%` }} />
      </div>
      <div
        className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white opacity-0 transition-opacity group-hover:opacity-100"
        style={{ left: `${progressPercent}%` }}
      />
      {hover ? (
        <div
          className="pointer-events-none absolute -top-8 -translate-x-1/2 rounded bg-black/85 px-2 py-1 text-[11px] text-zinc-200"
          style={{ left: `${hover.x}%` }}
        >
          {formatDuration(hover.time)}
        </div>
      ) : null}
      <span className="sr-only">{formatDuration(currentTime)}</span>
      <input
        type="range"
        aria-label="Позиция просмотра"
        aria-valuetext={formatDuration(currentTime)}
        min={0}
        max={duration || 1}
        step={0.1}
        value={Math.min(currentTime, duration || 1)}
        disabled={!duration}
        onChange={(event) => onSeek(event.currentTarget.valueAsNumber)}
        className="pointer-events-none absolute inset-0 w-full opacity-0 focus-visible:pointer-events-auto focus-visible:opacity-100"
      />
    </div>
  )
}

function TopBar({
  title,
  subtitle,
  visible,
  onBack
}: {
  title: string
  subtitle: string
  visible: boolean
  onBack: () => void
}): React.JSX.Element {
  return (
    <div
      className={`absolute inset-x-0 top-0 z-20 flex items-start gap-3 bg-gradient-to-b from-black/85 to-transparent px-6 pb-10 pt-5 transition-opacity ${
        visible ? 'opacity-100' : 'pointer-events-none opacity-0'
      }`}
    >
      <button
        type="button"
        aria-label="Назад к тайтлу"
        onClick={onBack}
        className="mt-0.5 flex size-9 items-center justify-center rounded-full bg-black/50 text-lg hover:bg-black/70"
      >
        ←
      </button>
      <div className="flex min-w-0 flex-col">
        <span className="truncate text-sm font-medium text-zinc-100">{title}</span>
        <span className="truncate text-xs text-zinc-400">{subtitle}</span>
      </div>
    </div>
  )
}

function StatusScreen({
  title,
  subtitle,
  spinner = false,
  actions
}: {
  title: string
  subtitle: string
  spinner?: boolean
  actions?: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-3 bg-black/80 px-6 text-center">
      {spinner ? <div className="size-8 animate-spin rounded-full border-2 border-zinc-700 border-t-red-500" /> : null}
      <span className="text-base font-medium text-zinc-100">{title}</span>
      <span className="max-w-md text-sm text-zinc-400">{subtitle}</span>
      {actions ? <div className="mt-2 flex gap-2">{actions}</div> : null}
    </div>
  )
}

function NoStreamScreen({
  dubs,
  dubQualities,
  tried,
  onRetry,
  onPick,
  onBack
}: {
  dubs: string[]
  dubQualities: ReadonlyMap<string, DubQuality>
  tried: { player: string; reason: string }[]
  onRetry: () => void
  onPick: (dub: string) => void
  onBack: () => void
}): React.JSX.Element {
  return (
    <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-black px-6 text-center">
      <span className="text-lg font-medium">Нет доступного потока</span>
      <span className="max-w-lg text-sm text-zinc-400">
        Источник не отдал воспроизводимый поток. Попробуйте выбрать другую озвучку или повторить попытку.
      </span>
      {tried.length > 0 ? (
        <div className="flex flex-col gap-1 text-xs text-zinc-500">
          {tried.map((entry, index) => (
            <span key={`${entry.player}-${index}`}>{entry.player}: недоступен</span>
          ))}
        </div>
      ) : null}
      {dubs.length > 0 ? (
        <div className="flex max-w-xl flex-wrap justify-center gap-2">
          {dubs.map((dub) => (
            <button
              key={dub}
              type="button"
              onClick={() => onPick(dub)}
              className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:border-zinc-500 hover:text-white"
            >
              {dub} · {dubQualityLabel(dubQualities.get(dub))}
            </button>
          ))}
        </div>
      ) : null}
      <div className="flex gap-2">
        <button type="button" className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium" onClick={onRetry}>
          Попробовать снова
        </button>
        <button type="button" className="rounded-lg border border-zinc-700 px-4 py-2 text-sm" onClick={onBack}>
          К тайтлу
        </button>
      </div>
    </div>
  )
}

function IconButton({
  label,
  onClick,
  children
}: {
  label: string
  onClick: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="grid size-8 place-items-center rounded-full text-sm text-zinc-200 hover:bg-white/10"
    >
      {children}
    </button>
  )
}

function VolumeControl({
  volume,
  muted,
  onChange,
  onToggleMute
}: {
  volume: number
  muted: boolean
  onChange: (value: number) => void
  onToggleMute: () => void
}): React.JSX.Element {
  return (
    <div className="flex items-center gap-1.5">
      <IconButton label={muted ? 'Включить звук' : 'Выключить звук'} onClick={onToggleMute}>
        {muted || volume === 0 ? '🔇' : '🔊'}
      </IconButton>
      <input
        aria-label="Громкость"
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={muted ? 0 : volume}
        onChange={(event) => onChange(Number(event.target.value))}
        className="h-1 w-20 accent-red-600"
      />
    </div>
  )
}

function MenuButton({
  label,
  open,
  onClick,
  children
}: {
  label: string
  open: boolean
  onClick: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={onClick}
        className={`rounded-full px-3 py-1 text-xs transition-colors ${
          open ? 'bg-white/15 text-white' : 'text-zinc-300 hover:bg-white/10'
        }`}
      >
        {label}
      </button>
      {children}
    </div>
  )
}

function MenuPanel({ open, children }: { open: boolean; children: React.ReactNode }): React.JSX.Element | null {
  if (!open) {
    return null
  }
  return (
    <div
      role="menu"
      className="absolute bottom-9 right-0 flex max-h-72 min-w-[160px] flex-col gap-0.5 overflow-y-auto rounded-lg border border-zinc-700 bg-zinc-950/95 p-1 shadow-xl backdrop-blur"
    >
      {children}
    </div>
  )
}

function MenuOption({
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
      role="menuitemradio"
      aria-checked={active}
      onClick={onClick}
      className={`rounded px-2.5 py-1.5 text-left text-xs ${
        active ? 'bg-red-600/20 text-red-200' : 'text-zinc-300 hover:bg-white/10'
      }`}
    >
      {children}
    </button>
  )
}
