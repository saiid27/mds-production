import type { ComponentType, ReactNode } from 'react'
import { cn } from '@/lib/utils'


export function Section({ id, className, children }: { id?: string; className?: string; children: ReactNode }) {
  return (
    <section id={id} className={cn('px-4 py-16 sm:px-6 sm:py-20', className)}>
      <div className="mx-auto max-w-7xl">{children}</div>
    </section>
  )
}

export function SectionHeading({ eyebrow, title, subtitle, center = true }: { eyebrow?: string; title: string; subtitle?: string; center?: boolean }) {
  return (
    <div className={cn('mb-10 max-w-3xl', center && 'mx-auto text-center')}>
      {eyebrow && <p className="mb-2 text-sm font-semibold uppercase tracking-wider text-secondary">{eyebrow}</p>}
      <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h2>
      {subtitle && <p className="mt-3 text-muted-foreground">{subtitle}</p>}
    </div>
  )
}

export function PageHero({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="border-b bg-card px-4 py-14 sm:px-6">
      <div className="mx-auto max-w-4xl text-center">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
        {subtitle && <p className="mt-4 text-lg text-muted-foreground">{subtitle}</p>}
      </div>
    </div>
  )
}

export function FeatureGrid({ items, icons }: { items: { title: string; text: string }[]; icons?: ComponentType<{ className?: string }>[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((f, i) => {
        const Icon = icons?.[i % icons.length]
        return (
          <div key={f.title} className="rounded-lg border bg-card p-5">
            {Icon && (
              <div className="mb-3 flex size-9 items-center justify-center rounded-md bg-accent text-accent-foreground">
                <Icon className="size-4" />
              </div>
            )}
            <h3 className="font-semibold">{f.title}</h3>
            <p className="mt-1.5 text-sm text-muted-foreground">{f.text}</p>
          </div>
        )
      })}
    </div>
  )
}
