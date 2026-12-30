/** Choose the higher WCAG contrast against the accent (at least 4.58:1). */
export function accentForeground(hex: string): '#000' | '#fff' {
  const channels = [1, 3, 5].map((offset) => {
    const srgb = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4
  })
  const luminance = 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!
  return luminance >= Math.sqrt(0.0525) - 0.05 ? '#000' : '#fff'
}
