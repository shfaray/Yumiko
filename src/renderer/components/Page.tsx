interface PageProps {
  title: string
  subtitle?: string
  children: React.ReactNode
}

export function Page({ title, subtitle, children }: PageProps): React.JSX.Element {
  return (
    <section className="flex h-full flex-col gap-6 overflow-y-auto px-8 py-7">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-50">{title}</h1>
        {subtitle ? <p className="text-sm text-zinc-400">{subtitle}</p> : null}
      </header>
      {children}
    </section>
  )
}

export function EmptyState({ title, hint }: { title: string; hint: string }): React.JSX.Element {
  return (
    <div className="grid flex-1 place-items-center rounded-xl border border-dashed border-zinc-800 px-6 py-16 text-center">
      <div className="flex max-w-sm flex-col gap-2">
        <p className="text-sm font-medium text-zinc-300">{title}</p>
        <p className="text-xs leading-relaxed text-zinc-500">{hint}</p>
      </div>
    </div>
  )
}
