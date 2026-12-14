import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, ClipboardList } from 'lucide-react'
import { PageHeader } from '@/components/layout/page-header'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/input'
import { EmptyState, ErrorState } from '@/components/ui/states'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useWorkspace } from '@/features/organizations/workspace-context'
import { RequirePermission } from '@/features/common/guards'
import { useMemberNames } from '@/features/accounting/hooks'
import { fetchAuditLogs } from '@/services/accounting'
import { formatDateTime } from '@/lib/format'
import { errorMessage } from '@/lib/errors'

const PAGE = 50
const FILTERS = ['', 'journal', 'fiscal_year', 'member', 'insert', 'update', 'delete']

function AuditTrail() {
  const { t, i18n } = useTranslation()
  const lang = i18n.resolvedLanguage ?? 'fr'
  const { organization } = useWorkspace()
  const names = useMemberNames(organization.id)
  const [page, setPage] = useState(0)
  const [action, setAction] = useState('')
  const q = useQuery({
    queryKey: ['org', organization.id, 'audit', page, action],
    queryFn: () => fetchAuditLogs(organization.id, page, PAGE, action || undefined),
    placeholderData: keepPreviousData,
  })
  const pages = Math.max(1, Math.ceil((q.data?.count ?? 0) / PAGE))
  return (
    <div>
      <PageHeader title={t('app:audit.title')} description={t('app:audit.subtitle')}
        actions={
          <NativeSelect value={action} onChange={(e) => { setAction(e.target.value); setPage(0) }} className="w-48" aria-label={t('app:audit.filter')}>
            {FILTERS.map((f) => <option key={f} value={f}>{f ? t(`app:audit.filters.${f}`) : t('app:audit.all')}</option>)}
          </NativeSelect>
        } />
      {q.error ? <ErrorState title={t('common:error_title')} message={errorMessage(q.error, t)} /> : q.data?.rows.length === 0 ? (
        <EmptyState icon={ClipboardList} title={t('app:audit.empty')} />
      ) : (
        <div className="overflow-hidden rounded-lg border bg-card">
          <Table>
            <TableHeader><TableRow className="hover:bg-transparent">
              <TableHead>{t('app:audit.when')}</TableHead><TableHead>{t('app:audit.who')}</TableHead>
              <TableHead>{t('app:audit.action')}</TableHead><TableHead className="hidden md:table-cell">{t('app:audit.target')}</TableHead>
            </TableRow></TableHeader>
            <TableBody>
              {q.data?.rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="whitespace-nowrap text-xs">{formatDateTime(r.created_at, lang)}</TableCell>
                  <TableCell className="text-sm">{r.actor_id ? names.get(r.actor_id) ?? '—' : t('app:audit.system')}</TableCell>
                  <TableCell className="font-mono text-xs" dir="ltr">{r.action}</TableCell>
                  <TableCell className="hidden max-w-96 truncate font-mono text-xs text-muted-foreground md:table-cell" dir="ltr">
                    {r.target_table}{r.target_id ? ` · ${r.target_id.slice(0, 8)}` : ''}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <div className="mt-3 flex items-center justify-end gap-2 text-sm">
        <Button variant="outline" size="icon-sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)} aria-label={t('common:previous')}><ChevronLeft className="rtl:rotate-180" /></Button>
        <span className="tabular">{page + 1} / {pages}</span>
        <Button variant="outline" size="icon-sm" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)} aria-label={t('common:next')}><ChevronRight className="rtl:rotate-180" /></Button>
      </div>
    </div>
  )
}

export function AuditPage() {
  return <RequirePermission permission="audit.view"><AuditTrail /></RequirePermission>
}
