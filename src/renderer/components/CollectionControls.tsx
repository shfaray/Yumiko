import { useId, useRef } from 'react'

export const secondaryButton = 'cinema-control'
export const primaryButton = 'cinema-control cinema-accent border-transparent'

export function CollectionTabs<Id extends string>({ items, active, onSelect }: {
  items: { id: Id; label: string; count: number }[]
  active: Id
  onSelect: (id: Id) => void
}) {
  return <div role="group" aria-label="Фильтр списка" className="cinema-collection-tabs">
    {items.map(({ id, label, count }) => (
      <button key={id} type="button" aria-pressed={active === id} onClick={() => onSelect(id)}>
        {label} <span>{count}</span>
      </button>
    ))}
  </div>
}

export function RowActions({ label, actions }: {
  label: string
  actions: { label: string; run: () => void; disabled?: boolean; danger?: boolean }[]
}) {
  const id = useId()
  const panel = useRef<HTMLDivElement>(null)
  return <>
    <button type="button" className="cinema-control cinema-overflow" aria-label={label} popoverTarget={id}>…</button>
    <div id={id} ref={panel} popover="auto" role="group" aria-label={label} className="cinema-panel cinema-action-panel">
      {actions.map(({ label, run, disabled, danger }) => (
        <button key={label} type="button" disabled={disabled} className={danger ? 'cinema-danger' : undefined}
          onClick={() => { panel.current?.hidePopover(); run() }}>
          {label}
        </button>
      ))}
    </div>
  </>
}

export type Confirmation = { title: string; detail: string; action: string; run: () => void }

export function ConfirmAction({ request, onClose }: { request: Confirmation | null; onClose: () => void }) {
  const title = useId()
  const detail = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  if (!request) return null
  return <dialog ref={(node) => { dialog.current = node; if (node && !node.open) node.showModal() }}
    className="cinema-panel cinema-modal" aria-labelledby={title} aria-describedby={detail} onClose={onClose}>
    <h2 id={title} className="text-base font-semibold">{request.title}</h2>
    <p id={detail} className="text-sm text-zinc-400">{request.detail}</p>
    <div className="flex justify-end gap-2">
      <button type="button" autoFocus className={secondaryButton} onClick={() => dialog.current?.close()}>Отмена</button>
      <button type="button" className="cinema-control cinema-danger" onClick={() => { dialog.current?.close(); request.run() }}>
        {request.action}
      </button>
    </div>
  </dialog>
}
