import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Clock } from 'lucide-react'
import { daysLeft, expiryReminder, type BillingOverview } from '@/services/billing'
import { formatDate } from '@/lib/format'
import { cn } from '@/lib/utils'

/**
 * Trial countdown (always visible during the trial) and renewal reminders
 * 7, 3 and 1 day(s) before the end of a paid period.
 */
export function SubscriptionBanner({ billing }: { billing: BillingOverview }) {
  const { t, i18n } = useTranslation()
  if (billing.state !== 'trial' && billing.state !== 'active') return null
  const reminder = expiryReminder(billing.period_end)
  if (billing.state === 'active' && !reminder) return null
  const days = daysLeft(billing.period_end)
  const urgent = reminder !== null && reminder <= 3
  return (
    <div
      role="status"
      className={cn(
        'no-print flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-1.5 text-center text-xs font-medium',
        urgent ? 'bg-destructive/12 text-destructive' : reminder ? 'bg-warning/15 text-amber-800 dark:text-warning' : 'bg-info/10 text-info',
      )}
    >
      <Clock className="size-3.5" aria-hidden />
      <span>
        {billing.state === 'trial'
          ? t('billing:banner.trial', { count: days, date: formatDate(billing.period_end, i18n.language) })
          : t('billing:banner.renew', { count: days, date: formatDate(billing.period_end, i18n.language) })}
      </span>
      {billing.can_manage && (
        <Link to="/app/billing" className="underline underline-offset-2">{billing.state === 'trial' ? t('billing:banner.subscribe') : t('billing:banner.renew_now')}</Link>
      )}
    </div>
  )
}
