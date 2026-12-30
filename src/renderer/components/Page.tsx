interface PageProps {
  title: string
  subtitle?: string
  children: React.ReactNode
}

export function Page({ title, subtitle, children }: PageProps): React.JSX.Element {
  return (
    <section className="cinema-page flex h-full flex-col gap-5 overflow-y-auto">
      <header className="flex flex-col gap-1">
        <h1 className="cinema-heading">{title}</h1>
        {subtitle ? <p className="text-sm text-zinc-400">{subtitle}</p> : null}
      </header>
      {children}
    </section>
  )
}

export function EmptyState({ title, hint, children }: { title: string; hint: string; children?: React.ReactNode }): React.JSX.Element {
  return (
    <div className="grid flex-1 place-items-center rounded-xl border border-dashed border-zinc-800 px-6 py-16 text-center">
      <div className="flex max-w-sm flex-col gap-2">
        <p className="text-sm font-medium text-zinc-300">{title}</p>
        <p className="text-xs leading-relaxed text-zinc-500">{hint}</p>
        {children}
      </div>
    </div>
  )
}
