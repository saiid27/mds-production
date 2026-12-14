import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { PageHeader } from '@/components/layout/page-header'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/misc'
import { ErrorState } from '@/components/ui/states'
import { fetchPlatformReport } from '@/services/admin'
import { errorMessage } from '@/lib/errors'
import { useAdmin } from './admin-context'
import { AdminForbidden } from './admin-layout'
import { MoneyList, StatCard } from './admin-ui'

export function PlatformReportsPage() {
  const { t } = useTranslation()
  const { can } = useAdmin()
  const allowed = can('platform.reports.view')
  const today = new Date().toISOString().slice(0, 10)
  const [from, setFrom] = useState(`${today.slice(0, 4)}-01-01`)
  const [to, setTo] = useState(today)
  const valid = Boolean(from && to && from <= to)
  const query = useQuery({ queryKey: ['admin', 'report', from, to], queryFn: () => fetchPlatformReport(from, to), enabled: allowed && valid })
  if (!allowed) return <AdminForbidden />
  const report = query.data
  return <div className="space-y-4"><PageHeader title={t('admin:reports.title')} description={t('admin:reports.note')} />
    <div className="flex flex-wrap gap-3"><label>{t('admin:reports.from')}<Input type="date" value={from} onChange={e => setFrom(e.target.value)} /></label><label>{t('admin:reports.to')}<Input type="date" min={from} value={to} onChange={e => setTo(e.target.value)} /></label></div>
    {!valid && <p role="alert">{t('admin:reports.invalid_range')}</p>}
    {query.isLoading && <Spinner />}{query.error && <ErrorState title={t('common:error_title')} message={errorMessage(query.error, t)} />}
    {valid && report && <>
      <div className="grid gap-3 sm:grid-cols-3"><StatCard label={t('admin:dashboard.active_paid')} value={report.active_paid} /><StatCard label={t('admin:dashboard.trials')} value={report.active_trials} /><StatCard label={t('admin:dashboard.expired')} value={report.expired} /><StatCard label={t('admin:reports.collections')} value={<MoneyList rows={report.collections} />} /><StatCard label={t('admin:reports.mrr')} value={<MoneyList rows={report.mrr} field="mrr" />} /></div>
      {(['by_month', 'by_plan', 'by_method'] as const).map(group => <section key={group} className="rounded border p-4"><h2 className="mb-3 font-semibold">{t(`admin:reports.${group}`)}</h2>{report[group].length === 0 && <p>{t('admin:audit.empty')}</p>}{report[group].map((row, index) => <div key={index} className="flex justify-between gap-4 border-b py-2"><span>{'month' in row ? row.month : 'plan' in row ? row.plan : row.method}</span><MoneyList rows={[row]} /></div>)}</section>)}
      <p>{t('admin:reports.renewals')}: {report.renewals.renewed} / {report.renewals.ended}</p><p>{t('admin:reports.conversions')}: {report.conversions.converted} / {report.conversions.trials}</p>
    </>}
  </div>
}
