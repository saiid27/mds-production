import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { PageHeader } from '@/components/layout/page-header'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ErrorState } from '@/components/ui/states'
import { Spinner } from '@/components/ui/misc'
import { fetchDashboardStats } from '@/services/admin'
import { errorMessage } from '@/lib/errors'
import { formatDate } from '@/lib/format'
import { AccessStateBadge } from '@/features/billing/status'
import { useAdmin } from './admin-context'
import { AdminForbidden } from './admin-layout'
import { MoneyList, StatCard } from './admin-ui'

export function AdminDashboardPage() {
  const { t, i18n } = useTranslation()
  const { can } = useAdmin()
  const stats = useQuery({ queryKey: ['admin', 'stats'], queryFn: fetchDashboardStats, enabled: can('platform.dashboard.view') })
  if (!can('platform.dashboard.view')) return <AdminForbidden />
  if (stats.isLoading) return <Spinner label={t('common:loading')} />
  if (stats.error || !stats.data) return <ErrorState title={t('common:error_title')} message={errorMessage(stats.error, t)} onRetry={() => void stats.refetch()} retryLabel={t('common:retry')} />
  const s = stats.data
  const n = (k: keyof typeof s.states) => s.states[k] ?? 0
  const lang = i18n.language
  return (
    <div className="space-y-5">
      <PageHeader title={t('admin:dashboard.title')} description={t('admin:dashboard.subtitle')} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label={t('admin:dashboard.merchants_total')} value={s.merchants_total} hint={t('admin:dashboard.new_30d', { count: s.new_registrations_30d })} />
        <StatCard label={t('admin:dashboard.active_paid')} value={n('active')} />
        <StatCard label={t('admin:dashboard.trials')} value={n('trial')} />
        <StatCard label={t('admin:dashboard.expired')} value={n('expired')} hint={t('admin:dashboard.no_subscription', { count: n('none') })} />
        <StatCard label={t('admin:dashboard.suspended')} value={n('suspended')} />
        <StatCard label={t('admin:dashboard.pending_payments')} value={<Link to="/admin/payments" className="underline-offset-2 hover:underline">{s.payments.pending}</Link>} />
        <StatCard label={t('admin:dashboard.approved_payments')} value={s.payments.approved} hint={t('admin:dashboard.rejected', { count: s.payments.rejected })} />
        <StatCard label={t('admin:dashboard.revenue_total')} value={<MoneyList rows={s.revenue} />} hint={<>{t('admin:dashboard.this_month')}: <MoneyList rows={s.revenue} field="this_month" /></>} />
      </div>
      <p className="text-xs text-muted-foreground">{t('admin:dashboard.revenue_note')}</p>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>{t('admin:dashboard.upcoming')}</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {s.upcoming_expirations.length === 0 && <p className="text-muted-foreground">{t('admin:dashboard.none')}</p>}
            {s.upcoming_expirations.map((e) => (
              <Link key={e.organization_id} to={`/admin/merchants/${e.organization_id}`} className="flex items-center justify-between gap-2 rounded-md border p-2.5 hover:bg-muted">
                <span className="font-medium">{e.name}</span>
                <span className="flex items-center gap-2"><AccessStateBadge state={e.state} /> {formatDate(e.period_end, lang)}</span>
              </Link>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>{t('admin:dashboard.recent')}</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {s.recent_registrations.length === 0 && <p className="text-muted-foreground">{t('admin:dashboard.none')}</p>}
            {s.recent_registrations.map((e) => (
              <Link key={e.organization_id} to={`/admin/merchants/${e.organization_id}`} className="flex items-center justify-between gap-2 rounded-md border p-2.5 hover:bg-muted">
                <span className="font-medium">{e.name}</span>
                <span className="flex items-center gap-2"><AccessStateBadge state={e.state} /> {formatDate(e.created_at, lang)}</span>
              </Link>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
