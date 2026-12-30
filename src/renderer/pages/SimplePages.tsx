import { EmptyState, Page } from '../components/Page'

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
