import * as React from 'react'
import { Dialog as D, AlertDialog as AD } from 'radix-ui'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { buttonVariants } from './button'

export const Dialog = D.Root
export const DialogTrigger = D.Trigger
export const DialogClose = D.Close

export function DialogContent({
  className,
  children,
  closeLabel = 'Close',
  ...props
}: React.ComponentProps<typeof D.Content> & { closeLabel?: string }) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-black/50 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0" />
      <D.Content
        className={cn(
          'fixed start-1/2 top-1/2 z-50 grid max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-lg -translate-y-1/2 overflow-y-auto rounded-lg border bg-card p-5 shadow-xl ltr:-translate-x-1/2 rtl:translate-x-1/2 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95',
          className,
        )}
        {...props}
      >
        {children}
        <D.Close className="absolute end-3 top-3 rounded-sm p-1 opacity-70 hover:opacity-100" aria-label={closeLabel}>
          <X className="size-4" />
        </D.Close>
      </D.Content>
    </D.Portal>
  )
}
export function DialogHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return <div className={cn('mb-3 flex flex-col gap-1 pe-6', className)} {...props} />
}
export function DialogFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return <div className={cn('mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)} {...props} />
}
export function DialogTitle({ className, ...props }: React.ComponentProps<typeof D.Title>) {
  return <D.Title className={cn('text-lg font-semibold', className)} {...props} />
}
export function DialogDescription({ className, ...props }: React.ComponentProps<typeof D.Description>) {
  return <D.Description className={cn('text-sm text-muted-foreground', className)} {...props} />
}

/** Side sheet (mobile navigation, detail panels). */
export function SheetContent({
  className,
  children,
  side = 'start',
  closeLabel = 'Close',
  ...props
}: React.ComponentProps<typeof D.Content> & { side?: 'start' | 'end'; closeLabel?: string }) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-black/50 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
      <D.Content
        className={cn(
          'fixed inset-y-0 z-50 flex w-72 max-w-[85vw] flex-col bg-card shadow-xl data-[state=open]:animate-in',
          side === 'start' ? 'start-0 ltr:data-[state=open]:slide-in-from-left rtl:data-[state=open]:slide-in-from-right' : 'end-0 ltr:data-[state=open]:slide-in-from-right rtl:data-[state=open]:slide-in-from-left',
          className,
        )}
        {...props}
      >
        {children}
        <D.Close className="absolute end-3 top-3 rounded-sm p-1 opacity-70 hover:opacity-100" aria-label={closeLabel}>
          <X className="size-4" />
        </D.Close>
      </D.Content>
    </D.Portal>
  )
}

interface ConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: React.ReactNode
  confirmLabel: string
  cancelLabel: string
  destructive?: boolean
  loading?: boolean
  onConfirm: () => void
  children?: React.ReactNode
}

/** Confirmation for consequential actions (posting, reversing, closing periods). */
export function ConfirmDialog(p: ConfirmDialogProps) {
  return (
    <AD.Root open={p.open} onOpenChange={p.onOpenChange}>
      <AD.Portal>
        <AD.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <AD.Content className="fixed start-1/2 top-1/2 z-50 grid w-[calc(100%-1.5rem)] max-w-md -translate-y-1/2 gap-3 rounded-lg border bg-card p-5 shadow-xl ltr:-translate-x-1/2 rtl:translate-x-1/2">
          <AD.Title className="text-lg font-semibold">{p.title}</AD.Title>
          {p.description && <AD.Description className="text-sm text-muted-foreground">{p.description}</AD.Description>}
          {p.children}
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AD.Cancel className={buttonVariants({ variant: 'outline' })}>{p.cancelLabel}</AD.Cancel>
            <button
              type="button"
              className={buttonVariants({ variant: p.destructive ? 'destructive' : 'default' })}
              disabled={p.loading}
              onClick={p.onConfirm}
            >
              {p.confirmLabel}
            </button>
          </div>
        </AD.Content>
      </AD.Portal>
    </AD.Root>
  )
}
