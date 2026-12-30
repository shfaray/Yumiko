type PageId = 'home' | 'catalog' | 'library' | 'history' | 'downloads' | 'settings'

interface SidebarProps {
  active: PageId
  onNavigate: (page: PageId) => void
  downloadCount: number
}

const NAV_ITEMS: ReadonlyArray<{ id: PageId; label: string }> = [
  { id: 'home', label: 'Главная' },
  { id: 'catalog', label: 'Каталог' },
  { id: 'library', label: 'Библиотека' },
  { id: 'history', label: 'История' },
  { id: 'downloads', label: 'Загрузки' },
  { id: 'settings', label: 'Настройки' }
]

export function Sidebar({ active, onNavigate, downloadCount }: SidebarProps): React.JSX.Element {
  return (
    <aside className="flex w-56 shrink-0 flex-col border-r border-zinc-800 bg-zinc-900/60">
      <div className="flex h-16 items-center gap-2 px-5">
        <span className="grid size-8 place-items-center rounded-lg bg-red-600 text-sm font-bold text-white">Y</span>
        <span className="text-lg font-semibold tracking-tight text-zinc-100">Yumiko</span>
      </div>

      <nav className="flex flex-col gap-1 p-3" aria-label="Разделы">
        {NAV_ITEMS.map((item) => {
          const isActive = item.id === active
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`rounded-lg px-3 py-2 text-left text-sm transition-colors ${
                isActive
                  ? 'bg-zinc-800 text-zinc-50'
                  : 'text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200'
              }`}
            >
              {item.label}
              {item.id === 'downloads' && downloadCount > 0 ? <span className="ml-2 text-zinc-400">{downloadCount}</span> : null}
            </button>
          )
        })}
      </nav>

    </aside>
  )
}

export type { PageId }
