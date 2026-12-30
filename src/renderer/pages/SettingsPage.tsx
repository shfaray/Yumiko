import { cloneElement, useId, useState, type ReactElement } from 'react'
import type { Settings, SettingsPatch } from '../../shared/settings'
import { DEFAULT_APPEARANCE } from '../../shared/settings'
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
        <div className="cinema-settings">
          <div className="flex flex-col gap-3">
          <h2 className="font-semibold">Оформление</h2>
          <SettingRow label="Тема" hint="Тёмная включена по умолчанию">
            <Select disabled={pending} value={settings.theme} options={THEME_OPTIONS}
              onChange={(theme) => void patch({ theme })} />
          </SettingRow>
          <SettingRow label="Цвет акцента" hint="Цвет кнопок и выделений">
            <AccentPicker key={settings.accent} accent={settings.accent} disabled={pending}
              onApply={(accent) => void patch({ accent })} />
          </SettingRow>
          <SettingRow label="Градиенты" hint="Декоративная подсветка поверхностей">
            <Toggle checked={settings.gradients} disabled={pending} onChange={(gradients) => void patch({ gradients })} />
          </SettingRow>
          <SettingRow label="Анимации" hint="Системное ограничение движения всегда учитывается">
            <Toggle checked={settings.animations} disabled={pending} onChange={(animations) => void patch({ animations })} />
          </SettingRow>
          <SettingRow label="Плотность карточек" hint="Размер постеров в списках и сетках">
            <Select disabled={pending} value={settings.cardDensity} options={[
              { value: 'normal', label: 'Обычная' }, { value: 'compact', label: 'Плотная' }
            ]} onChange={(cardDensity) => void patch({ cardDensity })} />
          </SettingRow>
          <button type="button" className="self-start rounded-lg px-3 py-2 text-sm underline" disabled={pending}
            onClick={() => void patch(DEFAULT_APPEARANCE)}>Сбросить оформление</button>
          <h2 className="mt-4 font-semibold">Воспроизведение и кеш</h2>
          <SettingRow label="Качество по умолчанию" hint="Используется в загрузках и встроенном плеере">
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

          <SettingRow label="Автопропуск OP/ED" hint="Пропускать заставку и концовку автоматически">
            <Toggle
              checked={settings.autoSkipOpening}
              disabled={pending}
              onChange={(checked) => void patch({ autoSkipOpening: checked })}
            />
          </SettingRow>
          </div>
          <aside className="cinema-preview" aria-label="Предпросмотр оформления">
            <h2 className="font-semibold">Предпросмотр</h2>
            <div className="cinema-preview-scene"><strong>Вечерний сеанс</strong></div>
            <span className="cinema-accent mb-3 inline-block rounded-md px-3 py-1.5 text-xs font-semibold">Смотреть</span>
            <div className="cinema-preview-cards" aria-hidden="true"><span /><span /><span /><span /></div>
          </aside>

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
  children: ReactElement<{ id?: string }>
}): React.JSX.Element {
  const id = useId()
  return (
    <div className="flex items-center justify-between gap-6 rounded-xl border border-zinc-800 bg-zinc-900/40 px-4 py-3">
      <div className="flex flex-col gap-0.5">
        <label htmlFor={id} className="text-sm text-zinc-200">{label}</label>
        <span className="text-xs text-zinc-500">{hint}</span>
      </div>
      {cloneElement(children, { id })}
    </div>
  )
}

function AccentPicker({ id, accent, disabled, onApply }: {
  id?: string
  accent: string
  disabled: boolean
  onApply: (accent: string) => void
}): React.JSX.Element {
  const [color, setColor] = useState(accent.toLowerCase())
  return (
    <div className="flex items-center gap-2">
      <input id={id} type="color" value={color} className="h-8 w-12 cursor-pointer" disabled={disabled}
        onChange={(event) => setColor(event.currentTarget.value)} />
      <button type="button" className="rounded-md border border-zinc-700 px-2 py-1 text-xs disabled:opacity-50"
        disabled={disabled || color === accent.toLowerCase()} onClick={() => onApply(color)}>Применить</button>
    </div>
  )
}

function Select<T extends string | number>({
  value,
  options,
  onChange,
  disabled,
  id
}: {
  value: T
  options: ReadonlyArray<{ value: T; label: string }>
  onChange: (value: T) => void
  disabled?: boolean
  id?: string
}): React.JSX.Element {
  return (
    <select
      id={id}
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
  disabled,
  id
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
  id?: string
}): React.JSX.Element {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 rounded-full transition-colors disabled:opacity-50 ${
        checked ? 'cinema-accent' : 'bg-zinc-700 text-zinc-950'
      }`}
    >
      <span
        className={`absolute left-0 top-0.5 size-5 rounded-full bg-current transition-transform ${
          checked ? 'translate-x-5.5' : 'translate-x-0.5'
        }`}
      />
    </button>
  )
}
