import { useState } from 'react'
import type { Poster } from '../../shared/domain'
import { posterUrl } from '../lib/poster'

interface PosterImageProps {
  poster: Poster | string | null
  size?: 'small' | 'medium' | 'big' | 'huge' | 'fullsize'
  alt: string
  className?: string
  eager?: boolean
}

export function PosterImage({ poster, size = 'medium', alt, className = '', eager = false }: PosterImageProps): React.JSX.Element {
  const source = typeof poster === 'object' ? poster?.[size] : poster
  const [failedSource, setFailedSource] = useState<string>()

  if (!source || failedSource === source) {
    return (
      <div className={`grid place-items-center bg-zinc-800 text-center text-xs text-zinc-500 ${className}`} aria-label={alt || undefined} aria-hidden={!alt}>
        {alt ? 'Нет постера' : null}
      </div>
    )
  }

  return (
    <img
      src={posterUrl(source)}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      draggable={false}
      onError={() => setFailedSource(source)}
      className={`bg-zinc-800 object-cover ${className}`}
    />
  )
}
