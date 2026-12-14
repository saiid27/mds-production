import * as React from 'react'
import { AlertTriangle, CircleAlert, Info, CheckCircle2, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from './button'

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon
  title: string
  description?: React.ReactNode
  action?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-6 py-10 text-center', className)}>
      {Icon && (
        <div className="mb-1 flex size-11 items-center justify-center rounded-full bg-accent text-accent-foreground">
          <Icon className="size-5" aria-hidden />
        </div>
      )}
      <p className="font-semibold">{title}</p>
      {description && <p className="max-w-md text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

export function ErrorState({ title, message, onRetry, retryLabel }: { title: string; message?: string; onRetry?: () => void; retryLabel?: string }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-6 py-8 text-center">
      <CircleAlert className="size-6 text-destructive" aria-hidden />
      <p className="font-semibold">{title}</p>
      {message && <p className="max-w-md text-sm text-muted-foreground">{message}</p>}
      {onRetry && retryLabel && (
        <Button variant="outline" size="sm" onClick={onRetry} className="mt-1">
          {retryLabel}
        </Button>
      )}
    </div>
  )
}

const ALERT_STYLES = {
  info: { cls: 'border-info/30 bg-info/8 text-foreground', icon: Info, iconCls: 'text-info' },
  warning: { cls: 'border-warning/40 bg-warning/10 text-foreground', icon: AlertTriangle, iconCls: 'text-warning' },
  error: { cls: 'border-destructive/30 bg-destructive/8 text-foreground', icon: CircleAlert, iconCls: 'text-destructive' },
  success: { cls: 'border-success/30 bg-success/8 text-foreground', icon: CheckCircle2, iconCls: 'text-success' },
} as const

export function Alert({
  variant = 'info',
  title,
  children,
  className,
}: {
  variant?: keyof typeof ALERT_STYLES
  title?: string
  children?: React.ReactNode
  className?: string
}) {
  const s = ALERT_STYLES[variant]
  const Icon = s.icon
  return (
    <div role={variant === 'error' ? 'alert' : 'status'} className={cn('flex gap-3 rounded-lg border p-3 text-sm', s.cls, className)}>
      <Icon className={cn('mt-0.5 size-4 shrink-0', s.iconCls)} aria-hidden />
      <div className="space-y-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="text-muted-foreground">{children}</div>}
      </div>
    </div>
  )
}
