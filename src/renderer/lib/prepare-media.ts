import Hls from 'hls.js'
import type { ResolvedStream } from '../../shared/domain'

// Verify that the candidate can produce media without disturbing the visible video.
export async function prepareMedia(stream: Extract<ResolvedStream, { ok: true }>, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  const video = document.createElement('video')
  video.preload = 'auto'
  const hls = stream.kind === 'hls' && Hls.isSupported() ? new Hls() : null
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(15_000)])
  const fail = new Error('Не удалось открыть эпизод')
  let onAbort: () => void = () => undefined
  try {
    await new Promise<void>((resolve, reject) => {
      onAbort = () => reject(fail)
      deadline.addEventListener('abort', onAbort, { once: true })
      video.addEventListener('loadeddata', () => resolve(), { once: true })
      video.addEventListener('error', () => reject(fail), { once: true })
      if (hls) {
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (data.fatal) reject(fail)
        })
        hls.loadSource(stream.url)
        hls.attachMedia(video)
      } else {
        video.src = stream.url
      }
    })
  } finally {
    deadline.removeEventListener('abort', onAbort)
    hls?.destroy()
    video.removeAttribute('src')
    video.load()
  }
}
