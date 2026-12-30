import { useEffect, useState } from 'react'
import type { DubQuality, TitleEpisodes } from '../../shared/domain'
import { apiCall } from './api'

function qualityEpisode(
  { players }: TitleEpisodes['dubs'][number],
  episodeNumber: number | undefined,
  useFirstEpisode: boolean
): number | undefined {
  const available = players.flatMap(({ episodes }) => episodes)
  if (available.some(({ number }) => Number(number) === episodeNumber)) {
    return episodeNumber
  }
  return useFirstEpisode ? available.map(({ number }) => Number(number)).find((number) => number > 0) : undefined
}

export function useDubQualities(
  titleId: number,
  episodeNumber: number | undefined,
  episodes: TitleEpisodes | undefined,
  options: { warmup?: boolean; useFirstEpisode?: boolean } = {}
): ReadonlyMap<string, DubQuality> {
  const { warmup = false, useFirstEpisode = false } = options
  const [qualities, setQualities] = useState(() => new Map<string, DubQuality>())

  useEffect(() => {
    if (!episodes) {
      return
    }
    const { dubs } = episodes
    let cancelled = false

    async function load(): Promise<void> {
      let failures = 0
      for (const dub of dubs) {
        if (cancelled) {
          break
        }
        const numberToProbe = qualityEpisode(dub, episodeNumber, useFirstEpisode)
        if (!numberToProbe) {
          continue
        }
        const { name } = dub
        const cachedOnly = !warmup || !navigator.onLine || failures >= 3
        try {
          const result = await apiCall(window.yumiko.stream.dubQuality({
            titleId, episodeNumber: numberToProbe, dub: name, cachedOnly
          }))
          if (cancelled) {
            break
          }
          if (result.status === 'found') {
            const { quality } = result
            if (!cachedOnly) {
              failures = 0
            }
            setQualities((previous) => new Map(previous).set(JSON.stringify([titleId, numberToProbe, name]), quality))
          } else if (!cachedOnly) {
            failures = result.status === 'unavailable' ? failures + 1 : 3
          }
        } catch {
          if (!cachedOnly) {
            failures += 1
          }
        }
      }
    }

    const timer = window.setTimeout(() => void load(), 0)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [titleId, episodeNumber, episodes, warmup, useFirstEpisode])

  const current = new Map<string, DubQuality>()
  for (const dub of episodes?.dubs ?? []) {
    const number = qualityEpisode(dub, episodeNumber, useFirstEpisode)
    const quality = qualities.get(JSON.stringify([titleId, number, dub.name]))
    if (quality) {
      current.set(dub.name, quality)
    }
  }
  return current
}

export function dubQualityLabel(quality: DubQuality | undefined): string {
  return quality ? `${quality.declared ? '≈' : ''}${quality.height}p` : '—'
}
