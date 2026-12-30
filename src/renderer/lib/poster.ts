/** Постер идёт через локальный кеш main, а не напрямую с CDN источника. */
export function posterUrl(url: string): string {
  return `yumi-poster://poster/${encodeURIComponent(url)}`
}
