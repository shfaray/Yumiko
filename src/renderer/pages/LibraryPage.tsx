import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { LibraryStatus } from '../../shared/domain'
import { TitleCard } from '../components/Cards'
import { CollectionTabs, ConfirmAction, RowActions, secondaryButton, type Confirmation } from '../components/CollectionControls'
import { useLibraryMutation } from '../components/ContinueWatching'
import { EmptyState, Page } from '../components/Page'
import { ErrorBanner, Skeleton } from '../components/Status'
import { apiCall } from '../lib/api'
import { LIBRARY_STATUS_LABELS, LIBRARY_STATUS_ORDER } from '../lib/labels'

export function LibraryPage({ onOpenTitle, onCatalog }: { onOpenTitle: (id: number) => void; onCatalog: () => void }) {
  const [active, setActive] = useState<LibraryStatus>('watching')
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const library = useQuery({
    queryKey: ['library'], networkMode: 'always', queryFn: () => apiCall(window.yumiko.library.list())
  })
  const mutation = useLibraryMutation()
  const entries = library.data ?? []
  const visible = entries.filter(({ status }) => status === active)

  return <Page title="Библиотека" subtitle="Ваши тайтлы по библиотечным статусам">
    <CollectionTabs active={active} onSelect={setActive} items={LIBRARY_STATUS_ORDER.map((id) => ({
      id, label: LIBRARY_STATUS_LABELS[id], count: entries.filter(({ status }) => status === id).length
    }))} />
    {library.isError ? <ErrorBanner title="Не удалось обновить библиотеку" error={library.error} onRetry={() => void library.refetch()} /> : null}
    {mutation.isError ? <ErrorBanner compact title="Не удалось изменить библиотечный статус" error={mutation.error} /> : null}
    {library.isPending ? <div className="cinema-card-grid">
      {Array.from({ length: 8 }, (_, index) => <Skeleton key={index} className="aspect-[2/3]" />)}
    </div> : null}
    {library.data && !visible.length ? <EmptyState title="В этой вкладке пусто"
      hint="Откройте тайтл в каталоге и нажмите «В библиотеку», чтобы выбрать библиотечный статус.">
      <button type="button" className={`${secondaryButton} mx-auto mt-2`} onClick={onCatalog}>Открыть каталог</button>
    </EmptyState> : null}
    {visible.length ? <div className="cinema-card-grid">
      {visible.map(({ title, titleId, status }) => <article key={titleId} className="relative min-w-0">
        <TitleCard title={title} onOpen={onOpenTitle} wide />
        <div className="absolute left-1.5 top-1.5 rounded-lg bg-zinc-900">
          <RowActions label={`Действия: ${title.title}`} actions={[
            ...LIBRARY_STATUS_ORDER.filter((id) => id !== status).map((id) => ({
              label: LIBRARY_STATUS_LABELS[id], disabled: mutation.isPending,
              run: () => mutation.mutate({ titleId, status: id })
            })),
            { label: 'Убрать из библиотеки', danger: true, disabled: mutation.isPending,
              run: () => setConfirmation({ title: 'Убрать тайтл из библиотеки?', action: 'Убрать',
                detail: `«${title.title}» исчезнет из библиотеки. Позиция и история просмотра сохранятся.`,
                run: () => mutation.mutate({ titleId, status: null }) }) }
          ]} />
        </div>
      </article>)}
    </div> : null}
    <ConfirmAction request={confirmation} onClose={() => setConfirmation(null)} />
  </Page>
}
