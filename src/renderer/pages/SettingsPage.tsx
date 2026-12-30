import { useState } from 'react'
import type { Settings, SettingsPatch } from '../../shared/settings'
import { Page } from '../components/Page'

interface SettingsPageProps {
  settings: Settings | null
  onPatch: (patch: SettingsPatch) => Promise<void>
}

const QUALITY_OPTIONS = [
  { value: '1080p', label: '1080p' },
  { value: '720p', label: '720p' },
  { value: '480p', label: '480p' }
] as const

const THEME_OPTIONS = [
  { value: 'dark', label: 'Тёмная' },
  { value: 'light', label: 'Светлая' },
  { value: 'system', label: 'Системная' }
] as const

const CACHE_OPTIONS = [
  { value: 500, label: '500 МБ' },
  { value: 1000, label: '1 ГБ' },
  { value: 2000, label: '2 ГБ' }
] as const

export function SettingsPage({ settings, onPatch }: SettingsPageProps): React.JSX.Element {
  const [pending, setPending] = useState(false)

  const patch = async (next: SettingsPatch): Promise<void> => {
    setPending(true)
    try {
      await onPatch(next)
    } finally {
      setPending(false)
    }
  }

  return (
    <Page title="Настройки" subtitle="Воспроизведение, тема и кеш">
      {settings ? (
        <div className="flex max-w-2xl flex-col gap-3">
          <SettingRow label="Качество по умолчанию" hint="Используется в загрузках и плеере">
            <Select
              disabled={pending}
              value={settings.defaultQuality}
              options={QUALITY_OPTIONS}
              onChange={(value) => void patch({ defaultQuality: value })}
            />
          </SettingRow>

          <SettingRow label="Спрашивать качество загрузки" hint="Показывать выбор качества перед загрузкой эпизода">
            <Toggle checked={!settings.skipDownloadQualityPrompt} disabled={pending}
              onChange={(checked) => void patch({ skipDownloadQualityPrompt: !checked })} />
          </SettingRow>

          <SettingRow label="Тема" hint="Тёмная включена по умолчанию">
            <Select
              disabled={pending}
              value={settings.theme}
              options={THEME_OPTIONS}
              onChange={(value) => void patch({ theme: value })}
            />
          </SettingRow>

          <SettingRow label="Автопропуск OP/ED" hint="Пропускать заставку и концовку автоматически">
            <Toggle
              checked={settings.autoSkipOpening}
              disabled={pending}
              onChange={(checked) => void patch({ autoSkipOpening: checked })}
            />
          </SettingRow>

          <SettingRow label="Автоплей следующего эпизода" hint="Запускать следующий эпизод после завершения">
            <Toggle
              checked={settings.autoplayNext}
              disabled={pending}
              onChange={(checked) => void patch({ autoplayNext: checked })}
            />
          </SettingRow>

          <SettingRow label="Лимит кеша постеров" hint="Постеры хранятся на диске с LRU-очисткой">
            <Select
              disabled={pending}
              value={settings.posterCacheLimitMb}
              options={CACHE_OPTIONS}
              onChange={(value) => void patch({ posterCacheLimitMb: value })}
            />
          </SettingRow>
        </div>
      ) : (
        <p className="text-sm text-zinc-500">Загружаем настройки…</p>
      )}
    </Page>
  )
}

function SettingRow({
  label,
  hint,
  children
}: {
  label: string
  hint: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="flex items-center justify-between gap-6 rounded-xl border border-zinc-800 bg-zinc-900/40 px-4 py-3">
      <div className="flex flex-col gap-0.5">
        <span className="text-sm text-zinc-200">{label}</span>
        <span className="text-xs text-zinc-500">{hint}</span>
      </div>
      {children}
    </div>
  )
}

function Select<T extends string | number>({
  value,
  options,
  onChange,
  disabled
}: {
  value: T
  options: ReadonlyArray<{ value: T; label: string }>
  onChange: (value: T) => void
  disabled?: boolean
}): React.JSX.Element {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(event) => {
        const selected = options.find((option) => String(option.value) === event.target.value)
        if (selected) {
          onChange(selected.value)
        }
      }}
      className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm text-zinc-200 outline-none focus:border-red-600 disabled:opacity-50"
    >
      {options.map((option) => (
        <option key={String(option.value)} value={String(option.value)}>
          {option.label}
        </option>
      ))}
    </select>
  )
}

function Toggle({
  checked,
  onChange,
  disabled
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
}): React.JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 rounded-full transition-colors disabled:opacity-50 ${
        checked ? 'bg-red-600' : 'bg-zinc-700'
      }`}
    >
      <span
        className={`absolute top-0.5 size-5 rounded-full bg-white transition-transform ${
          checked ? 'translate-x-5.5' : 'translate-x-0.5'
        }`}
      />
    </button>
  )
}
