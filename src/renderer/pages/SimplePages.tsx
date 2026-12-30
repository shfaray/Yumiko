import { EmptyState, Page } from '../components/Page'

export function HomePage(): React.JSX.Element {
  return (
    <Page title="Главная" subtitle="Новинки, онгоинги и продолжение просмотра">
      <EmptyState
        title="Каталог подключится на этапе 2"
        hint="Здесь появятся hero-блок и четыре ряда из GET /feed."
      />
    </Page>
  )
}

export function CatalogPage(): React.JSX.Element {
  return (
    <Page title="Каталог" subtitle="Поиск и фильтры">
      <EmptyState
        title="Поиск и каталог подключится на этапе 2"
        hint="Строка поиска, жанры, год, тип и статус будут ходить в GET /anime."
      />
    </Page>
  )
}

export function LibraryPage(): React.JSX.Element {
  return (
    <Page title="Библиотека" subtitle="Пять статусов и прогресс">
      <EmptyState
        title="Библиотека появится на этапе 3"
        hint="Записи, статусы и «продолжить смотреть» опираются на таблицы progress и library_entries."
      />
    </Page>
  )
}

export function HistoryPage(): React.JSX.Element {
  return (
    <Page title="История" subtitle="Просмотренные эпизоды">
      <EmptyState
        title="История появится на этапе 3"
        hint="Одна строка на эпизод, без дублей, с переходом к продолжению."
      />
    </Page>
  )
}

export function DownloadsPage(): React.JSX.Element {
  return (
    <Page title="Загрузки" subtitle="Очередь и офлайн-эпизоды">
      <EmptyState
        title="Загрузки появятся на этапе 6"
        hint="Очередь, докачка и файлы в userData/downloads."
      />
    </Page>
  )
}
