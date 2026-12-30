export type PageId = 'home' | 'catalog' | 'library' | 'history' | 'downloads' | 'settings'

const NAV_ITEMS = {
  home: { label: 'Главная', icon: 'M3 10 12 3l9 7v10H4V10m5 10v-6h6v6' },
  catalog: { label: 'Каталог', icon: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z' },
  library: { label: 'Библиотека', icon: 'M4 4h5v16H4z M9 4h5v16H9z M14 5l4-1 4 15-4 1z' },
  history: { label: 'История просмотра', icon: 'M3 12a9 9 0 1 1 2.6 6.4 M3 6v6h6 M12 7v5l4 2' },
  downloads: { label: 'Загрузки', icon: 'M12 3v12m-5-5 5 5 5-5 M4 16v5h16v-5' },
  settings: { label: 'Настройки', icon: 'M5 4v5m0 4v7 M12 4v10m0 4v2 M19 4v2m0 4v10 M3 9h4v4H3z M10 14h4v4h-4z M17 6h4v4h-4z' }
} satisfies Record<PageId, { label: string; icon: string }>

export function pageLabel(page: PageId): string {
  return NAV_ITEMS[page].label
}

export function Sidebar({ active, onNavigate, downloadCount }: {
  active: PageId
  onNavigate: (page: PageId) => void
  downloadCount: number
}): React.JSX.Element {
  return (
    <aside className="cinema-rail">
      <span className="cinema-mark" aria-label="Yumiko">Y</span>
      <nav className="cinema-nav" aria-label="Разделы">
        {(Object.keys(NAV_ITEMS) as PageId[]).map((id) => {
          const { label, icon } = NAV_ITEMS[id]
          const showCount = id === 'downloads' && downloadCount > 0
          return (
            <button key={id} type="button" onClick={() => onNavigate(id)} aria-label={label}
              aria-current={id === active ? 'page' : undefined} className="cinema-nav-button">
              <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={icon} />
              </svg>
              {showCount ? <span className="cinema-nav-count">{downloadCount}</span> : null}
              <span className="cinema-nav-label" aria-hidden="true">{label}</span>
            </button>
          )
        })}
      </nav>
    </aside>
  )
}
