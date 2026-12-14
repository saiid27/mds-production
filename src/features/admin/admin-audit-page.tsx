import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { PageHeader } from '@/components/layout/page-header'
import { ErrorState } from '@/components/ui/states'
import { Spinner } from '@/components/ui/misc'
import { NativeSelect } from '@/components/ui/input'
import { fetchAuditLog } from '@/services/admin'
import { errorMessage } from '@/lib/errors'
import { formatDateTime } from '@/lib/format'
import { useAdmin } from './admin-context'
import { AdminForbidden } from './admin-layout'
import { Pager } from './admin-ui'

function AuditPage({ security = false }: { security?: boolean }) {
  const { t, i18n } = useTranslation()
  const { can } = useAdmin()
  const allowed = can(security ? 'platform.security.view' : 'platform.audit.view')
  const [category, setCategory] = useState('')
  const [page, setPage] = useState(0)
  const filter = security ? 'security' : category || null
  const query = useQuery({ queryKey: ['admin', 'audit', filter, page], queryFn: () => fetchAuditLog(filter, page), enabled: allowed })
  if (!allowed) return <AdminForbidden />
  return <div className="space-y-4">
    <PageHeader title={t(security ? 'admin:security.title' : 'admin:audit.title')} />
    {!security && <NativeSelect aria-label={t('admin:audit.category')} value={category} onChange={e => { setCategory(e.target.value); setPage(0) }}>
      <option value="">{t('common:all')}</option>
      {['security', 'settings', 'plan', 'payment', 'subscription', 'merchant', 'support'].map(c => <option key={c} value={c}>{c}</option>)}
    </NativeSelect>}
    {query.isLoading && <Spinner />}
    {query.error && <ErrorState title={t('common:error_title')} message={errorMessage(query.error, t)} onRetry={() => void query.refetch()} retryLabel={t('common:retry')} />}
    {query.data?.length === 0 && <p>{t('admin:audit.empty')}</p>}
    <div className="space-y-2">{query.data?.map(row => <article key={row.id} className="rounded border p-3 text-sm">
      <p className="font-medium">{row.action}</p>
      <p>{row.actor_name ?? row.actor_id ?? '—'} · {row.organization_name ?? '—'} · {formatDateTime(row.created_at, i18n.language)}</p>
      <details><summary>{t('admin:audit.details')}</summary><pre dir="ltr" className="overflow-auto whitespace-pre-wrap">{JSON.stringify(row.details, null, 2)}</pre></details>
    </article>)}</div>
    <Pager page={page} total={Number(query.data?.[0]?.total ?? 0)} onPage={setPage} />
  </div>
}
export function AdminAuditPage() { return <AuditPage /> }
export function SecurityEventsPage() { return <AuditPage security /> }
