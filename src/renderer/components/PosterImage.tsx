import { useState } from 'react'
import type { Poster } from '../../shared/domain'
import { posterUrl } from '../lib/poster'

interface PosterImageProps {
  poster: Poster
  size?: 'small' | 'medium' | 'big' | 'huge' | 'fullsize'
  alt: string
  className?: string
}

export function PosterImage({ poster, size = 'medium', alt, className = '' }: PosterImageProps): React.JSX.Element {
  const [failed, setFailed] = useState(false)

  if (failed) {
    return (
      <div className={`grid place-items-center bg-zinc-800 text-center text-xs text-zinc-500 ${className}`} aria-label={alt}>
        Нет постера
      </div>
    )
  }

  return (
    <img
      src={posterUrl(poster[size])}
      alt={alt}
      loading="lazy"
      draggable={false}
      onError={() => setFailed(true)}
      className={`bg-zinc-800 object-cover ${className}`}
    />
  )
}
