import * as React from 'react'
import { Tabs as TB, Switch as SW, Checkbox as CB } from 'radix-ui'
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'

export const Tabs = TB.Root
export function TabsList({ className, ...props }: React.ComponentProps<typeof TB.List>) {
  return <TB.List className={cn('inline-flex h-9 items-center gap-1 rounded-md bg-muted p-1 text-muted-foreground', className)} {...props} />
}
export function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TB.Trigger>) {
  return (
    <TB.Trigger
      className={cn('inline-flex items-center justify-center rounded-sm px-3 py-1 text-sm font-medium whitespace-nowrap transition-all data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-xs', className)}
      {...props}
    />
  )
}
export const TabsContent = TB.Content

export function Switch({ className, ...props }: React.ComponentProps<typeof SW.Root>) {
  return (
    <SW.Root
      className={cn('peer inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent bg-input transition-colors data-[state=checked]:bg-secondary disabled:cursor-not-allowed disabled:opacity-50', className)}
      {...props}
    >
      <SW.Thumb className="pointer-events-none block size-4 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-4 rtl:data-[state=checked]:-translate-x-4" />
    </SW.Root>
  )
}

export function Checkbox({ className, ...props }: React.ComponentProps<typeof CB.Root>) {
  return (
    <CB.Root
      className={cn('peer size-4 shrink-0 rounded-sm border border-input bg-card data-[state=checked]:border-secondary data-[state=checked]:bg-secondary data-[state=checked]:text-secondary-foreground disabled:opacity-50', className)}
      {...props}
    >
      <CB.Indicator className="flex items-center justify-center">
        <Check className="size-3" strokeWidth={3} />
      </CB.Indicator>
    </CB.Root>
  )
}
