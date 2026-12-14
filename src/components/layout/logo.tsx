import { cn } from '@/lib/utils'

/** Original MDS ERP mark: a ledger "M" with an emerald balance bar. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={cn('size-8', className)} aria-hidden>
      <rect width="40" height="40" rx="9" fill="#102B3C" />
      <path d="M9 29V12.5l6.5 8 4.5-5.5 4.5 5.5 6.5-8V29" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="9" y="31.5" width="22" height="2.5" rx="1.25" fill="#22C997" />
    </svg>
  )
}

export function Logo({ className, inverted }: { className?: string; inverted?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)} dir="ltr">
      <LogoMark />
      <span className={cn('text-lg font-bold tracking-tight', inverted ? 'text-white' : 'text-navy dark:text-white')}>
        MDS <span className="text-emerald">ERP</span>
      </span>
    </span>
  )
}
