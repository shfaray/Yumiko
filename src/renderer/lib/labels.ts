import type { LibraryStatus } from '../../shared/domain'

export const LIBRARY_STATUS_LABELS: Record<LibraryStatus, string> = {
  watching: 'Смотрю',
  planned: 'В планах',
  completed: 'Просмотрено',
  on_hold: 'Отложено',
  dropped: 'Брошено'
}

export const LIBRARY_STATUS_ORDER: LibraryStatus[] = ['watching', 'planned', 'completed', 'on_hold', 'dropped']
