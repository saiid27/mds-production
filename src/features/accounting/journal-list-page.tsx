import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, FilePlus2, ScrollText, Search } from 'lucide-react'
import { PageHeader } from '@/components/layout/page-header'
import { Button } from '@/components/ui/button'
import { Input, NativeSelect } from '@/components/ui/input'
import { AmountCell, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { EmptyState, ErrorState } from '@/components/ui/states'
import { Skeleton } from '@/components/ui/misc'
import { useWorkspace } from '@/features/organizations/workspace-context'
import { useDebounce } from '@/hooks/use-debounce'
import { fetchJournalEntries } from '@/services/accounting'
import { formatDate, formatMoney } from '@/lib/format'
import { errorMessage } from '@/lib/errors'
import type { JournalStatus } from '@/types/domain'
import { accountingKeys } from './hooks'
import { JournalStatusBadge } from './status-badge'

const PAGE_SIZE = 25
const STATUSES: (JournalStatus | 'all')[] = ['all', 'draft', 'pending_approval', 'approved', 'posted']

export function JournalListPage() {
  const { t, i18n } = useTranslation()
  const lang = i18n.resolvedLanguage ?? 'fr'
  const navigate = useNavigate()
  const { organization, can } = useWorkspace()
  const [params, setParams] = useSearchParams()
  const status = (params.get('status') as JournalStatus | 'all' | null) ?? 'all'
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const debounced = useDebounce(search, 350)

  const query = useQuery({
    queryKey: [...accountingKeys.journals(organization.id), { status, from, to, debounced, page }],
    queryFn: () => fetchJournalEntries({ orgId: organization.id, status, from: from || undefined, to: to || undefined, search: debounced, page, pageSize: PAGE_SIZE }),
    placeholderData: keepPreviousData,
  })
  const total = query.data?.count ?? 0
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <div>
      <PageHeader
        title={t('accounting:journals.title')}
        description={t('accounting:journals.subtitle')}
        actions={can('accounting.journal.create') && (
          <Button asChild><Link to="/app/accounting/journals/new"><FilePlus2 /> {t('accounting:journals.new')}</Link></Button>
        )}
      />
      <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute start-3 top-2.5 size-4 text-muted-foreground" />
          <Input value={search} onChange={(e) => { setSearch(e.target.value); setPage(0) }} placeholder={t('accounting:journals.search')} className="ps-9" aria-label={t('accounting:journals.search')} />
        </div>
        <NativeSelect value={status} onChange={(e) => { setParams(e.target.value === 'all' ? {} : { status: e.target.value }); setPage(0) }} aria-label={t('accounting:fields.status')} className="lg:w-44">
          {STATUSES.map((s) => <option key={s} value={s}>{s === 'all' ? t('accounting:journals.all_statuses') : t(`accounting:status.${s}`)}</option>)}
        </NativeSelect>
        <Input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(0) }} aria-label={t('common:from')} className="lg:w-40" />
        <Input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(0) }} aria-label={t('common:to')} className="lg:w-40" />
      </div>

      {query.error ? (
        <ErrorState title={t('common:error_title')} message={errorMessage(query.error, t)} onRetry={() => query.refetch()} retryLabel={t('common:retry')} />
      ) : (
        <div className="overflow-hidden rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>{t('accounting:fields.number')}</TableHead>
                <TableHead>{t('accounting:fields.date')}</TableHead>
                <TableHead>{t('accounting:fields.description')}</TableHead>
                <TableHead className="hidden md:table-cell">{t('accounting:fields.entry_type')}</TableHead>
                <TableHead className="text-end">{t('accounting:fields.amount')}</TableHead>
                <TableHead>{t('accounting:fields.status')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {query.isLoading && Array.from({ length: 6 }).map((_, i) => (
                <TableRow key={i}><TableCell colSpan={6}><Skeleton className="h-4 w-full" /></TableCell></TableRow>
              ))}
              {!query.isLoading && (query.data?.rows.length ?? 0) === 0 && (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={6}><EmptyState icon={ScrollText} title={t('accounting:journals.empty_title')} description={t('accounting:journals.empty_text')} /></TableCell>
                </TableRow>
              )}
              {query.data?.rows.map((e) => (
                <TableRow key={e.id} className="cursor-pointer" onClick={() => navigate(`/app/accounting/journals/${e.id}`)}>
                  <TableCell className="font-mono text-xs" dir="ltr">
                    <Link to={`/app/accounting/journals/${e.id}`} onClick={(ev) => ev.stopPropagation()} className="hover:underline">
                      {e.entry_number ?? t('accounting:journals.unnumbered')}
                    </Link>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{formatDate(e.entry_date, lang)}</TableCell>
                  <TableCell className="max-w-72 truncate">{e.description}</TableCell>
                  <TableCell className="hidden text-xs text-muted-foreground md:table-cell">{t(`accounting:entry_types.${e.entry_type}`)}</TableCell>
                  <AmountCell dir="ltr">{formatMoney(e.total_debit, e.currency_code, lang)}</AmountCell>
                  <TableCell><JournalStatusBadge status={e.status} reversed={Boolean(e.reversed_by_id)} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <div className="mt-3 flex items-center justify-between text-sm text-muted-foreground">
        <span>{t('common:results_count', { count: total })}</span>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon-sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)} aria-label={t('common:previous')}><ChevronLeft className="rtl:rotate-180" /></Button>
          <span className="tabular">{page + 1} / {pages}</span>
          <Button variant="outline" size="icon-sm" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)} aria-label={t('common:next')}><ChevronRight className="rtl:rotate-180" /></Button>
        </div>
      </div>
    </div>
  )
}
