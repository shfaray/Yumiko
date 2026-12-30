import { useEffect, useId, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiCall } from '../lib/api'

export function QuickSearch({ onClose, onTitle, onCatalog }: {
  onClose: (restoreFocus?: boolean) => void
  onTitle: (id: number) => void
  onCatalog: (query: string) => void
}): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const listId = useId()
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const [selected, setSelected] = useState(-1)
  const term = query.trim()

  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    input.current?.focus()
    return () => element.close()
  }, [])

  useEffect(() => {
    const timeout = window.setTimeout(() => setDebounced(term), 300)
    return () => window.clearTimeout(timeout)
  }, [term])

  const search = useQuery({
    queryKey: ['quick-search', debounced],
    queryFn: () => apiCall(window.yumiko.catalog.search({ q: debounced, limit: 6, offset: 0 })),
    enabled: debounced.length >= 2 && debounced === term
  })
  const items = debounced === term ? search.data?.items ?? [] : []
  const active = items[selected]

  return (
    <dialog ref={dialog} className="quick-search" aria-label="Быстрый поиск" onCancel={(event) => {
      event.preventDefault()
      onClose()
    }}>
      <form onSubmit={(event) => {
        event.preventDefault()
        if (active) onTitle(active.id)
        else if (term.length >= 2) onCatalog(term)
      }}>
        <header>
          <input ref={input} value={query} role="combobox" aria-label="Название тайтла"
            maxLength={100}
            aria-controls={listId} aria-expanded={items.length > 0} aria-autocomplete="list"
            aria-activedescendant={active ? `${listId}-${active.id}` : undefined}
            placeholder="Название тайтла" onChange={(event) => {
              setQuery(event.target.value)
              setSelected(-1)
            }} onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || !items.length) return
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault()
                const last = items.length - 1
                setSelected(event.key === 'ArrowDown'
                  ? (selected >= last ? 0 : selected + 1)
                  : (selected <= 0 ? last : selected - 1))
              }
            }} />
          <button type="button" onClick={() => onClose()} aria-label="Закрыть поиск">Esc</button>
        </header>
        <ul id={listId} role="listbox" aria-label="Результаты поиска" hidden={!items.length}>
          {items.map((item, index) => (
            <li key={item.id} id={`${listId}-${item.id}`} role="option" aria-selected={selected === index}
              onClick={() => onTitle(item.id)}>
              <span>{item.title}</span>{item.year ? <small>{item.year}</small> : null}
            </li>
          ))}
        </ul>
        <footer>
          <span role="status">{term.length < 2 ? 'Введите хотя бы два символа.'
            : debounced !== term || search.isPending ? 'Ищем тайтлы…'
              : search.isError ? 'Не удалось выполнить поиск.'
                : items.length === 0 ? 'Ничего не найдено.' : '↑ ↓ Выбрать'}</span>
          <button type="button" disabled={term.length < 2} onClick={() => onCatalog(term)}>Открыть каталог</button>
        </footer>
      </form>
    </dialog>
  )
}
