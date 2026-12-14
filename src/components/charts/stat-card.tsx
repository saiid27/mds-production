import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/misc'

interface StatCardProps {
  label: string
  value: string
  icon?: LucideIcon
  hint?: string
  tone?: 'default' | 'positive' | 'negative'
  loading?: boolean
  onClick?: () => void
}

export function StatCard({ label, value, icon: Icon, hint, tone = 'default', loading, onClick }: StatCardProps) {
  const Comp = onClick ? 'button' : 'div'
  return (
    <Card className={cn('p-4 text-start', onClick && 'transition-colors hover:border-secondary/60')}>
      <Comp onClick={onClick} className="block w-full text-start" type={onClick ? 'button' : undefined}>
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
          {Icon && <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
        </div>
        {loading ? (
          <Skeleton className="mt-2 h-7 w-32" />
        ) : (
          <p
            className={cn(
              'mt-1.5 truncate text-xl font-semibold tabular sm:text-2xl',
              tone === 'positive' && 'text-success',
              tone === 'negative' && 'text-destructive',
            )}
            dir="ltr"
          >
            {value}
          </p>
        )}
        {hint && <p className="mt-0.5 truncate text-xs text-muted-foreground">{hint}</p>}
      </Comp>
    </Card>
  )
}
