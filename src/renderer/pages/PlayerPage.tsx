import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import Hls from 'hls.js'
import type { DubQuality, ResolvedStream, StreamQuality, TitleEpisodes } from '../../shared/domain'
import type { Settings } from '../../shared/settings'
import { apiCall, errorMessage } from '../lib/api'
import { dubQualityLabel, useDubQualities } from '../lib/dub-quality'
import { formatDuration } from '../lib/format'
import { prepareMedia } from '../lib/prepare-media'
import { DownloadButton, useDownloads } from '../components/DownloadButton'
import { PosterImage } from '../components/PosterImage'

interface PlayerPageProps {
  titleId: number
  episodeNumber: number
  dub?: string
  playerId?: number
  downloadId?: string
  onDownloads: () => void
  onPlayDownload: (id: string, episodeNumber: number) => void
  settings: Settings | null
  onSettings: (settings: Settings) => void
  onExit: () => void
  onBackToTitle: () => void
  onPlay: (episodeNumber: number, dub?: string, playerId?: number) => void
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const
const CONTROLS_TIMEOUT_MS = 3000
const VOLUME_KEY = 'yumiko.player.volume'
const RATE_KEY = 'yumiko.player.rate'
type PlayerMenu = 'volume' | 'subtitles' | 'episodes' | 'settings'
type EpisodeTransition = { source: 'episodes' | 'transport'; message: string; pending: boolean }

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
  episodeNumber: initialEpisode,
  dub: initialDub,
  playerId: initialPlayer,
  downloadId: initialDownload,
  onDownloads,
  onPlayDownload,
  settings,
  onSettings,
  onExit,
  onBackToTitle,
  onPlay
}: PlayerPageProps): React.JSX.Element {
  const queryClient = useQueryClient()
  const [{ episodeNumber, dub, playerId, downloadId }, setEpisode] = useState({
    episodeNumber: initialEpisode, dub: initialDub, playerId: initialPlayer, downloadId: initialDownload
  })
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
  const [pipActive, setPipActive] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [networkAvailable, setNetworkAvailable] = useState(navigator.onLine)
  const [volume, setVolume] = useState(() => readNumber(VOLUME_KEY, 1))
  const [muted, setMuted] = useState(false)
  const [rate, setRate] = useState(() => readNumber(RATE_KEY, 1))
  const [levels, setLevels] = useState<{ index: number; height: number; label: string }[]>([])
  const [currentLevel, setCurrentLevel] = useState(-1)
  const [buffered, setBuffered] = useState(0)
  const [controlsVisible, setControlsVisible] = useState(true)
  const [menu, setMenu] = useState<PlayerMenu | null>(null)
  const [transition, setTransition] = useState<EpisodeTransition | null>(null)
  const [changingDub, setChangingDub] = useState(false)
  const [subtitle, setSubtitle] = useState('off')
  const [ended, setEnded] = useState(false)
  const [nextCountdown, setNextCountdown] = useState<number | null>(null)

  const videoRef = useRef<HTMLVideoElement | null>(null)
  const hlsRef = useRef<Hls | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const controlsRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuTrigger = useRef<HTMLButtonElement | null>(null)
  const transitionRef = useRef<AbortController | null>(null)
  const prepared = useRef(false)
  const exactResume = useRef(false)
  const lastSubtitle = useRef<string | null>(null)
  const resumeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    containerRef.current?.focus({ preventScroll: true })
  }, [])
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const resumeApplied = useRef(false)
  const resumeOverride = useRef<number | null>(null)
  const expiredRetry = useRef(false)
  const requestId = useRef(0)
  const resolveRef = useRef<() => void>(() => undefined)

  const details = titleQuery.data?.data
  const downloadList = useDownloads().data
  const downloads = downloadList?.entries
  const online = networkAvailable && !downloadList?.offline
  const local = downloads?.find((entry) => entry.titleId === titleId &&
    entry.episodeNumber === episodeNumber && entry.state === 'done' && entry.id !== downloadId)
  const episodes = episodesQuery.data?.data
  const activeDub = stream?.ok ? stream.dub : dub
  const activePlayer = stream?.ok && stream.playerId > 0 ? stream.playerId : playerId
  const episodeNumbers = useMemo(() => {
    const group = episodes?.dubs.find(({ name }) => name === activeDub)
    const numbers = new Set([episodeNumber])
    for (const player of group?.players ?? []) {
      for (const episode of player.episodes) numbers.add(Number(episode.number))
    }
    for (const entry of downloads ?? []) {
      if (entry.titleId === titleId && entry.dub === activeDub && entry.state === 'done') numbers.add(entry.episodeNumber)
    }
    return [...numbers].filter(Number.isFinite).sort((a, b) => a - b)
  }, [episodes, downloads, activeDub, titleId, episodeNumber])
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
    if (transitionRef.current && !prepared.current) return
    const id = requestId.current + 1
    requestId.current = id
    setResolving(true)
    setBuffering(false)
    setPipError(false)
    setPlaybackError(null)
    setMenu(null)
    setChangingDub(false)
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
    if (prepared.current) {
      prepared.current = false
      return
    }
    void resolveStream()
  }, [resolveStream])

  useEffect(() => {
    return () => {
      requestId.current += 1
      transitionRef.current?.abort()
      if (resumeTimer.current) clearTimeout(resumeTimer.current)
      void window.yumiko.stream.close()
    }
  }, [])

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
    }).then((result) => {
      if (!result.ok) return
      queryClient.setQueryData(['progress', titleId, episodeNumber], result.data)
      void queryClient.invalidateQueries({ queryKey: ['continue'] })
      void queryClient.invalidateQueries({ queryKey: ['history'] })
    })
  }, [titleId, episodeNumber, queryClient, stream])

  useEffect(() => {
    const timer = setInterval(saveProgress, 5000)
    const onUnload = (): void => saveProgress()
    window.addEventListener('beforeunload', onUnload)
    return () => {
      clearInterval(timer)
      window.removeEventListener('beforeunload', onUnload)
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
    if (!video || progressQuery.isPending) return
    const apply = (): void => {
      if (resumeApplied.current || !Number.isFinite(video.duration) || video.duration <= 0) return
      resumeApplied.current = true
      const target = resumeOverride.current ?? resumeAt
      resumeOverride.current = null
      if (exactResume.current ? target <= 0 || target >= video.duration : target <= 5 || target >= video.duration - 10) return
      video.currentTime = target
      setResumeFrom(target)
      setShowResume(true)
      if (resumeTimer.current) clearTimeout(resumeTimer.current)
      resumeTimer.current = setTimeout(() => setShowResume(false), 8000)
    }
    apply()
    video.addEventListener('loadedmetadata', apply)
    return () => video.removeEventListener('loadedmetadata', apply)
  }, [resumeAt, progressQuery.isPending, stream])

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
    if (nextCountdown === null || transition?.pending) {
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
  }, [nextCountdown, nextEpisode, onPlay, stream, dub, playerId, transition?.pending])

  const closeMenu = useCallback((restoreFocus = false) => {
    setMenu(null)
    if (restoreFocus) menuTrigger.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    if (!menu) return
    const panel = menuRef.current
    const focusTarget = panel?.querySelector<HTMLElement>('[aria-current="true"], input, select, button') ?? panel
    focusTarget?.focus()
    const onOutside = (event: PointerEvent): void => {
      const target = event.target
      if (!(target instanceof Node) || target === videoRef.current || panel?.contains(target) || menuTrigger.current?.contains(target)) return
      closeMenu(false)
    }
    window.addEventListener('pointerdown', onOutside)
    return () => window.removeEventListener('pointerdown', onOutside)
  }, [menu, closeMenu])

  useEffect(() => {
    if (!transition || transition.pending || (transition.source === 'episodes' && menu === 'episodes')) return
    const timer = setTimeout(() => setTransition(null), 5000)
    return () => clearTimeout(timer)
  }, [transition, menu])

  useEffect(() => {
    const video = videoRef.current
    const updatePiP = (): void => setPipActive(document.pictureInPictureElement === video)
    const updateFullscreen = (): void => setFullscreen(document.fullscreenElement === containerRef.current)
    const updateOnline = (): void => setNetworkAvailable(navigator.onLine)
    video?.addEventListener('enterpictureinpicture', updatePiP)
    video?.addEventListener('leavepictureinpicture', updatePiP)
    document.addEventListener('fullscreenchange', updateFullscreen)
    window.addEventListener('online', updateOnline)
    window.addEventListener('offline', updateOnline)
    return () => {
      video?.removeEventListener('enterpictureinpicture', updatePiP)
      video?.removeEventListener('leavepictureinpicture', updatePiP)
      document.removeEventListener('fullscreenchange', updateFullscreen)
      window.removeEventListener('online', updateOnline)
      window.removeEventListener('offline', updateOnline)
    }
  }, [])

  const showControls = useCallback(() => {
    setControlsVisible(true)
    if (hideTimer.current) {
      clearTimeout(hideTimer.current)
    }
    if (!menu && !ended && playing) {
      hideTimer.current = setTimeout(() => {
        if (!controlsRef.current?.contains(document.activeElement) &&
          !controlsRef.current?.querySelector('[data-player-timeline]:hover')) setControlsVisible(false)
      }, CONTROLS_TIMEOUT_MS)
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

  const selectSubtitle = useCallback((id: string) => {
    if (id !== 'off') lastSubtitle.current = id
    setSubtitle(id)
  }, [])

  const toggleSubtitle = useCallback(() => {
    if (!stream?.ok || !stream.subtitles.length) return
    const tracks = stream.subtitles
    const preferred = tracks.find(({ id }) => id === lastSubtitle.current) ?? tracks[0]
    if (preferred) selectSubtitle(tracks.some(({ id }) => id === subtitle) ? 'off' : preferred.id)
  }, [stream, subtitle, selectSubtitle])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const target = event.target as HTMLElement | null
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey ||
        document.querySelector('dialog[open]') || target?.isContentEditable) {
        return
      }
      const key = event.key.toLowerCase()
      if (key === 'escape' && menu) {
        event.preventDefault()
        if (!event.repeat) closeMenu(true)
        return
      }
      if (target?.closest('input, textarea, select') && key !== 'escape') return
      if (key === ' ' && target?.closest('button')) return
      showControls()
      if ((key === ' ' || key === 'k') && !event.repeat) {
        event.preventDefault()
        togglePlay()
      } else if (key === 'arrowleft') {
        event.preventDefault()
        seekBy(-5)
      } else if (key === 'arrowright') {
        event.preventDefault()
        seekBy(5)
      } else if (key === 'arrowup') {
        event.preventDefault()
        setVolume((value) => Math.min(1, Number((value + 0.1).toFixed(2))))
      } else if (key === 'arrowdown') {
        event.preventDefault()
        setVolume((value) => Math.max(0, Number((value - 0.1).toFixed(2))))
      } else if (key === 'm' && !event.repeat) {
        setMuted((value) => !value)
      } else if (key === 'f' && !event.repeat) {
        toggleFullscreen()
      } else if (key === 'c' && !event.repeat) {
        toggleSubtitle()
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
          saveProgress()
          onExit()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [togglePlay, seekBy, toggleFullscreen, toggleSubtitle, onExit, showControls, menu, closeMenu, saveProgress])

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
  const subtitleActive = subtitleTracks.some(({ id }) => id === subtitle)
  const controlsShown = controlsVisible || Boolean(menu) || buffering || Boolean(transition)
  const pending = transition?.pending ?? false
  const pipUnavailable = !document.pictureInPictureEnabled || typeof videoRef.current?.requestPictureInPicture !== 'function'
  const episodeSubtitle = [`Эпизод ${episodeNumber}`, stream?.ok ? stream.dub : dub].filter(Boolean).join(' · ')
  const switchDub = (name: string): void => {
    if (transitionRef.current) return
    saveProgress()
    onPlay(episodeNumber, name, undefined)
  }
  const toggleMenu = (name: PlayerMenu, button: HTMLButtonElement): void => {
    if (menu === name) {
      closeMenu(true)
    } else {
      menuTrigger.current = button
      setMenu(name)
    }
  }
  const localEpisode = (number: number) => downloads?.find((entry) => entry.titleId === titleId &&
    entry.dub === activeDub && entry.episodeNumber === number && entry.state === 'done')
  const neighborReason = (direction: -1 | 1): string | undefined => {
    if (pending) return 'Открываем эпизод…'
    const number = episodeNumber + direction
    if (!episodeNumbers.includes(number)) {
      if (direction < 0 && number < (episodeNumbers[0] ?? episodeNumber)) return 'Это первый эпизод'
      if (direction > 0 && number > (episodeNumbers.at(-1) ?? episodeNumber)) return 'Это последний эпизод'
      return 'Соседний эпизод недоступен'
    }
    if (!online && !localEpisode(number)) return 'Эпизод не загружен'
  }
  const changeEpisode = async (number: number, source: EpisodeTransition['source']): Promise<void> => {
    if (number === episodeNumber) {
      closeMenu(true)
      return
    }
    if (transitionRef.current || !activeDub || (!online && !localEpisode(number))) return
    const controller = new AbortController()
    const preparationId = crypto.randomUUID()
    const args = { titleId, episodeNumber: number, dub: activeDub, playerId: activePlayer,
      downloadId: !online ? localEpisode(number)?.id : undefined, preparationId }
    transitionRef.current = controller
    setTransition({ source, message: 'Открываем эпизод…', pending: true })
    let activated = false
    try {
      const candidate = await apiCall(window.yumiko.stream.resolve(args))
      if (!candidate.ok) throw new Error(candidate.reason === 'offline' ? 'Эпизод не загружен' : 'Не удалось открыть эпизод')
      await prepareMedia(candidate, controller.signal)
      controller.signal.throwIfAborted()
      saveProgress()
      if (candidate.kind === 'hls') {
        if (!await apiCall(window.yumiko.stream.finishPreparation(preparationId, true))) throw new Error('Не удалось открыть эпизод')
        activated = true
      } else {
        await apiCall(window.yumiko.stream.close())
      }
      if (controller.signal.aborted) return
      requestId.current += 1
      prepared.current = true
      exactResume.current = true
      expiredRetry.current = false
      resumeOverride.current = null
      setShowResume(false)
      setCurrentTime(0)
      setDuration(0)
      setBuffered(0)
      setEnded(false)
      setNextCountdown(null)
      setBuffering(false)
      setPlaybackError(null)
      setResolving(false)
      setSubtitle('off')
      setStream(candidate)
      setEpisode({ episodeNumber: number, dub: candidate.dub, playerId: candidate.playerId || undefined,
        downloadId: candidate.kind === 'mp4' ? candidate.id : undefined })
      closeMenu(menuRef.current?.contains(document.activeElement) ?? false)
      setTransition(null)
    } catch (error) {
      if (!controller.signal.aborted) setTransition({ source, message: errorMessage(error), pending: false })
    } finally {
      if (!activated) void window.yumiko.stream.finishPreparation(preparationId, false)
      if (transitionRef.current === controller) transitionRef.current = null
    }
  }
  const marks = currentEpisode
    ? [currentEpisode.opening, currentEpisode.ending].filter((mark): mark is { time: number; length: number } => Boolean(mark))
    : []

  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0
  const bufferedPercent = duration > 0 ? (buffered / duration) * 100 : 0

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      className="cinema-watch fixed inset-0 z-50 flex flex-col bg-black text-white"
      onMouseMove={showControls}
    >
      <video
        ref={videoRef}
        className="absolute inset-0 size-full bg-black"
        playsInline
        onClick={(event) => {
          event.stopPropagation()
          if (menu) {
            closeMenu(false)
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
        <>
          {details ? <PosterImage poster={details.poster} size="huge" alt="" eager className="absolute inset-0 size-full object-[center_25%]" /> : null}
          <StatusScreen title="Готовим поток…" subtitle="Соединяемся с хостинг-плеером" loading />
        </>
      ) : null}
      {buffering && !resolving && !playbackError ? (
        <div role="status" className="pointer-events-none absolute inset-0 grid place-items-center text-sm">
          <span className="cinema-watch-card flex items-center gap-3 px-4 py-2"><span className="cinema-watch-spinner" />Буферизация…</span>
        </div>
      ) : null}
      {pipError ? (
        <div role="status" className="absolute right-4 top-20 z-30 flex gap-3 rounded-lg bg-zinc-900 px-4 py-2 text-sm">
          Картинка в картинке недоступна
          <button type="button" onClick={() => setPipError(false)}>Закрыть</button>
        </div>
      ) : null}

      {!resolving && stream && !stream.ok && (stream.reason === 'offline' || (stream.reason === 'not_found' && downloadId)) ? (
        <StatusScreen title={stream.reason === 'offline' ? 'Нет сети' : 'Загрузка недоступна'}
          subtitle="Сохранённые эпизоды доступны без сети."
          actions={<>
            {local ? <button type="button" onClick={() => onPlayDownload(local.id, episodeNumber)}>Смотреть без сети</button> : null}
            {stream.reason === 'offline' ? <button type="button" onClick={() => void resolveStream()}>Повторить</button> : null}
            <button type="button" onClick={onDownloads}>Открыть загрузки</button>
          </>} />
      ) : null}

      {!resolving && stream && !stream.ok && stream.reason !== 'offline' && !(stream.reason === 'not_found' && downloadId) ? (
        <NoStreamScreen
          dubs={dubs.map((entry) => entry.name)}
          dubQualities={dubQualities}
          tried={stream.tried}
          onRetry={() => void resolveStream()}
          onPick={(name) => {
            requestId.current += 1
            onPlay(episodeNumber, name, playerId)
          }}
          onOffline={local ? () => onPlayDownload(local.id, episodeNumber) : undefined}
        />
      ) : null}

      {!resolving && playbackError ? (
        <StatusScreen
          title={playbackError}
          subtitle="Поток можно попробовать получить заново или выбрать другую озвучку"
          actions={
            <>
              <button type="button" className="cinema-accent" onClick={() => void resolveStream()}>
                Повторить
              </button>
              {stream?.ok && stream.kind === 'hls' && dubs.length > 1 ? <button type="button"
                aria-expanded={changingDub} onClick={() => setChangingDub(!changingDub)}>Другая озвучка</button> : null}
              {local ? <button type="button" onClick={() => onPlayDownload(local.id, episodeNumber)}>Смотреть без сети</button> : null}
              {changingDub ? <select autoFocus aria-label="Другая озвучка" defaultValue={stream?.ok ? stream.dub : dub}
                onChange={(event) => switchDub(event.currentTarget.value)}>
                {dubs.map((entry) => <option key={entry.name}>{entry.name}</option>)}
              </select> : null}
            </>
          }
        />
      ) : null}

      <TopBar title={title} subtitle={episodeSubtitle}
        visible={controlsShown || resolving || Boolean(playbackError) || !stream?.ok}
        onBack={() => { saveProgress(); onBackToTitle() }} />

      {!resolving && !playbackError && stream?.ok ? (
        <>
          {showResume ? (
            <div className="absolute right-6 top-20 z-20 flex items-center gap-3 rounded-lg bg-black/80 px-3 py-2 text-xs">
              <span role="status">Возобновлено с {formatDuration(resumeFrom)}</span>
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

          {!playing && !ended && !buffering ? (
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

          {ended && !menu && !transition ? (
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
            ref={controlsRef}
            role="group"
            aria-label="Управление воспроизведением"
            className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/95 via-black/60 to-transparent px-[clamp(8px,1.5vw,28px)] pb-2 pt-9 transition-opacity ${
              controlsShown ? 'opacity-100' : 'pointer-events-none opacity-0 focus-within:pointer-events-auto focus-within:opacity-100'
            }`}
            onFocus={showControls}
            onBlur={showControls}
          >
            <Timeline
              currentTime={currentTime}
              duration={duration}
              progressPercent={progressPercent}
              bufferedPercent={bufferedPercent}
              marks={marks}
              onLeave={showControls}
              onSeek={(time) => {
                if (videoRef.current) {
                  videoRef.current.currentTime = time
                }
              }}
            />

            {transition && (transition.source === 'transport' || menu !== 'episodes') ? (
              <p role={pending ? 'status' : 'alert'} className="cinema-watch-card absolute bottom-full left-1/2 -translate-x-1/2 px-3 py-2 text-sm">{transition.message}</p>
            ) : null}
            <div className="grid min-h-12 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center">
              <span className="whitespace-nowrap text-xs text-zinc-300 tabular-nums">
                {formatDuration(currentTime)} / {formatDuration(duration)}
              </span>
              <div className="flex items-center gap-[clamp(0px,1vw,12px)]">
                <IconButton label="Предыдущий эпизод" icon="previous" reason={neighborReason(-1)} onClick={() => void changeEpisode(episodeNumber - 1, 'transport')} />
                <IconButton label={playing ? 'Пауза' : 'Воспроизвести'} icon={playing ? 'pause' : 'play'} primary onClick={togglePlay} />
                <IconButton label="Следующий эпизод" icon="next" reason={neighborReason(1)} onClick={() => void changeEpisode(episodeNumber + 1, 'transport')} />
              </div>

              <div className="flex items-center justify-self-end gap-[clamp(0px,.3vw,6px)]">
                <IconButton label="Громкость" icon={muted || !volume ? 'muted' : 'volume'} expanded={menu === 'volume'} onClick={(button) => toggleMenu('volume', button)} />
                <IconButton label="Субтитры" icon="subtitles" pressed={subtitleActive}
                  expanded={subtitleTracks.length > 1 ? menu === 'subtitles' : undefined}
                  reason={subtitleTracks.length ? undefined : 'У эпизода нет субтитров'}
                  onClick={(button) => subtitleTracks.length === 1 ? toggleSubtitle() : toggleMenu('subtitles', button)} />
                <IconButton label="Список эпизодов" icon="episodes" expanded={menu === 'episodes'} onClick={(button) => toggleMenu('episodes', button)} />
                <IconButton label="Картинка в картинке" icon="pip" pressed={pipActive}
                  reason={pipUnavailable ? 'Картинка в картинке недоступна' : undefined}
                  onClick={() => { setPipError(false); void togglePiP(videoRef.current).catch(() => setPipError(true)) }} />
                <IconButton label="Настройки воспроизведения" icon="settings" expanded={menu === 'settings'} onClick={(button) => toggleMenu('settings', button)} />
                <IconButton label={fullscreen ? 'Выйти из полного экрана' : 'Полный экран'} icon="fullscreen" onClick={toggleFullscreen} />
              </div>
            </div>
            {menu ? (
              <div ref={menuRef} tabIndex={-1} role="group" aria-label={menuTrigger.current?.getAttribute('aria-label') ?? undefined}
                className="cinema-watch-menu cinema-watch-card">
                {menu === 'volume' ? <VolumeControl volume={volume} muted={muted} onChange={(value) => {
                  setVolume(value)
                  setMuted(false)
                }} onToggleMute={() => setMuted((value) => !value)} /> : null}
                {menu === 'subtitles' ? ['off', ...subtitleTracks.map(({ id }) => id)].map((id) => (
                  <button key={id} type="button" aria-pressed={id === (subtitleActive ? subtitle : 'off')} onClick={() => {
                    selectSubtitle(id)
                    closeMenu(true)
                  }}>{id === 'off' ? 'Выкл' : subtitleTracks.find((track) => track.id === id)?.label}</button>
                )) : null}
                {menu === 'episodes' ? <>
                  <h2 className="text-sm font-semibold">Список эпизодов</h2>
                  <p className="text-xs text-zinc-400">Озвучка: {activeDub}</p>
                  {transition?.source === 'episodes' ? <p role={pending ? 'status' : 'alert'} className="text-sm">{transition.message}</p> : null}
                  {episodeNumbers.map((number) => {
                    const current = number === episodeNumber
                    const downloaded = Boolean(localEpisode(number))
                    const unavailable = !current && (pending || (!online && !downloaded))
                    return <button key={number} type="button" aria-current={current ? 'true' : undefined} aria-disabled={unavailable || undefined}
                      className="flex justify-between gap-3 text-left aria-current:bg-white/15 aria-disabled:text-zinc-400 hover:bg-white/10"
                      onClick={() => { if (!unavailable) void changeEpisode(number, 'episodes') }}>
                      <span>Эпизод {number}</span>
                      <span>{current ? 'Текущий' : downloaded ? 'Загружен' : !online ? 'Эпизод не загружен' : ''}</span>
                    </button>
                  })}
                </> : null}
                {menu === 'settings' ? <>
                    {levels.length > 1 ? <label>Качество
                      <select aria-label="Качество" value={currentLevel} onChange={(event) => {
                        const level = Number(event.currentTarget.value)
                        if (hlsRef.current) {
                          hlsRef.current.currentLevel = level
                          setCurrentLevel(level)
                        }
                      }}>
                        <option value={-1}>Авто</option>
                        {levels.map((level) => <option key={level.index} value={level.index}>{level.label}</option>)}
                      </select>
                    </label> : null}
                     {stream.kind === 'hls' && dubs.length > 1 ? <label>Озвучка
                       <select aria-label="Озвучка" disabled={pending} value={stream.dub} onChange={(event) => switchDub(event.currentTarget.value)}>
                        {!dubs.some((entry) => entry.name === stream.dub) ? <option>{stream.dub}</option> : null}
                        {dubs.map((entry) => <option key={entry.name} value={entry.name}>
                          {entry.name} · {entry.name === stream.dub ? highestQualityLabel(stream.qualities) : dubQualityLabel(dubQualities.get(entry.name))}
                        </option>)}
                      </select>
                    </label> : null}
                    <label>Скорость
                      <select aria-label="Скорость" value={rate} onChange={(event) => setRate(Number(event.currentTarget.value))}>
                        {SPEEDS.map((speed) => <option key={speed} value={speed}>{speed}×</option>)}
                      </select>
                    </label>
                     {stream.kind === 'hls' ? <DownloadButton target={{ titleId, episodeNumber, dub: stream.dub, playerId: stream.playerId }}
                       settings={settings} onSettings={onSettings} /> : null}
                </> : null}
              </div>
            ) : null}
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
  onLeave,
  onSeek
}: {
  currentTime: number
  duration: number
  progressPercent: number
  bufferedPercent: number
  marks: { time: number; length: number }[]
  onLeave: () => void
  onSeek: (time: number) => void
}): React.JSX.Element {
  const [hover, setHover] = useState<{ x: number; time: number } | null>(null)

  return (
    <div
      data-player-timeline
      className="group relative h-5 cursor-pointer"
      onMouseMove={(event) => {
        const rect = event.currentTarget.getBoundingClientRect()
        const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
        setHover({ x: ratio * 100, time: ratio * duration })
      }}
      onMouseLeave={() => { setHover(null); onLeave() }}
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
        <div className="absolute top-0 h-full rounded-full bg-red-500" style={{ width: `${progressPercent}%` }} />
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
        className="absolute inset-0 w-full cursor-pointer opacity-0 focus-visible:opacity-100"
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
      className={`absolute inset-x-0 top-0 z-30 flex items-start gap-3 bg-gradient-to-b from-black/85 to-transparent px-6 pb-6 pt-5 transition-opacity ${
        visible ? 'opacity-100' : 'pointer-events-none opacity-0 focus-within:pointer-events-auto focus-within:opacity-100'
      }`}
    >
      <button
        type="button"
        aria-label="Назад"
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
  loading = false,
  actions
}: {
  title: string
  subtitle: string
  loading?: boolean
  actions?: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="cinema-watch-status">
      <div className="cinema-watch-card cinema-watch-message">
        <div role="status" className="flex flex-col items-center gap-2">
          {loading ? <span className="cinema-watch-spinner" aria-hidden="true" /> : null}
          <span className="text-lg font-semibold text-zinc-100">{title}</span>
          <span className="text-sm text-zinc-400">{subtitle}</span>
        </div>
        {actions ? <div className="flex flex-wrap justify-center gap-2">{actions}</div> : null}
      </div>
    </div>
  )
}

function NoStreamScreen({
  dubs,
  dubQualities,
  tried,
  onRetry,
  onPick,
  onOffline
}: {
  dubs: string[]
  dubQualities: ReadonlyMap<string, DubQuality>
  tried: { player: string; reason: string }[]
  onRetry: () => void
  onPick: (dub: string) => void
  onOffline?: () => void
}): React.JSX.Element {
  return (
    <StatusScreen title="Нет доступного потока"
      subtitle="Выберите другую озвучку или повторите попытку." actions={
      <div className="flex flex-col gap-3">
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
      <div className="flex flex-wrap justify-center gap-2">
        <button type="button" className="cinema-accent" onClick={onRetry}>
          Попробовать снова
        </button>
        {onOffline ? <button type="button" onClick={onOffline}>Смотреть без сети</button> : null}
      </div>
      </div>
    } />
  )
}

const ICONS = {
  previous: 'M5 5v14M19 5l-12 7 12 7z',
  next: 'M19 5v14M5 5l12 7-12 7z',
  play: 'm9 5 11 7-11 7z',
  pause: 'M9 5v14m6-14v14',
  volume: 'M3 9h4l5-4v14l-5-4H3zM15 9a5 5 0 0 1 0 6m2-9a8 8 0 0 1 0 12',
  muted: 'M3 9h4l5-4v14l-5-4H3zM16 10l5 5m0-5-5 5',
  subtitles: 'M3 5h18v14H3zM6 10h5m3 0h4M6 14h3m3 0h6',
  episodes: 'M3 5h18M3 10h8m-8 5h8m-8 4h5m6-7 7 4-7 4z',
  pip: 'M3 5h18v14H3zM12 11h8v7h-8z',
  settings: 'M3 6h18M3 12h18M3 18h18M8 3v6m8 0v6M11 15v6',
  fullscreen: 'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5'
} as const

function IconButton({
  label,
  icon,
  reason,
  primary,
  expanded,
  pressed,
  onClick,
}: {
  label: string
  icon: keyof typeof ICONS
  reason?: string
  primary?: boolean
  expanded?: boolean
  pressed?: boolean
  onClick: (button: HTMLButtonElement) => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      aria-label={label}
      aria-disabled={Boolean(reason) || undefined}
      aria-description={reason}
      aria-expanded={expanded}
      aria-pressed={pressed}
      title={reason ? undefined : label}
      onClick={(event) => { if (!reason) onClick(event.currentTarget) }}
      className={`cinema-watch-control ${primary ? 'cinema-watch-primary' : ''}`}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" fill={icon === 'play' ? 'currentColor' : 'none'} stroke="currentColor"
        strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={ICONS[icon]} /></svg>
      {reason ? <span className="cinema-watch-tooltip" aria-hidden="true">{reason}</span> : null}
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
      <IconButton label={muted ? 'Включить звук' : 'Выключить звук'} icon={muted || volume === 0 ? 'muted' : 'volume'} onClick={onToggleMute} />
      <input
        aria-label="Громкость"
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={muted ? 0 : volume}
        onChange={(event) => onChange(Number(event.target.value))}
        className="h-1 min-w-0 flex-1 accent-(--accent)"
      />
    </div>
  )
}
