import { ApiError, errorMessage } from '../lib/api'

export function Skeleton({ className = '', animated = true }: { className?: string; animated?: boolean }): React.JSX.Element {
  return <div aria-hidden="true" className={`rounded-lg bg-zinc-800/70 ${animated ? 'animate-pulse' : ''} ${className}`} />
}

export function ErrorBanner({
  error,
  onRetry,
  compact = false,
  title
}: {
  error: unknown
  onRetry?: () => void
  compact?: boolean
  title?: string
}): React.JSX.Element {
  const offline = error instanceof ApiError && error.code === 'offline'
  return (
    <div
      role="alert"
      className={`flex items-center justify-between gap-4 rounded-xl border border-red-900/60 bg-red-950 ${
        compact ? 'px-4 py-2' : 'px-5 py-4'
      }`}
    >
      <div className="flex flex-col gap-0.5">
        <span className="text-sm text-red-200">{title ?? (offline ? 'Нет сети' : 'Источник недоступен')}</span>
        <span className="text-xs text-red-200">{errorMessage(error)}</span>
      </div>
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="shrink-0 rounded-lg border border-red-800 px-3 py-1.5 text-xs text-red-200 transition-colors hover:bg-red-900/40"
        >
          Повторить
        </button>
      ) : null}
    </div>
  )
}

export function StaleBanner({ offline }: { offline: boolean }): React.JSX.Element {
  return (
    <div role="status" className="rounded-xl border border-amber-900/50 bg-amber-950 px-4 py-2 text-xs text-amber-200">
      {offline ? 'Нет сети — показаны сохранённые данные.' : 'Данные могли устареть, идёт обновление.'}
    </div>
  )
}
