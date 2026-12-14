import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { Download, Printer } from 'lucide-react'
import { PageHeader } from '@/components/layout/page-header'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input, NativeSelect } from '@/components/ui/input'
import { Spinner } from '@/components/ui/misc'
import { ErrorState } from '@/components/ui/states'
import { useWorkspace } from '@/features/organizations/workspace-context'
import { useBranches } from '@/features/organizations/use-workspace'
import { signedFileUrl } from '@/services/organizations'
import { formatDate, formatDateTime } from '@/lib/format'
import { errorMessage } from '@/lib/errors'
import { downloadBlob } from '@/lib/utils'
import { toCsv } from '@/lib/csv'

export interface ReportFilters {
  from: string
  to: string
  branchId: string
}

interface ReportShellProps {
  title: string
  filters: ReportFilters
  onFiltersChange: (f: ReportFilters) => void
  /** "range" for period reports, "asOf" for point-in-time (balance sheet). */
  mode: 'range' | 'asOf'
  loading?: boolean
  error?: unknown
  onRetry?: () => void
  csv?: () => unknown[][]
  csvName: string
  extraFilters?: ReactNode
  children: ReactNode
}

export function ReportShell(p: ReportShellProps) {
  const { t, i18n } = useTranslation()
  const lang = i18n.resolvedLanguage ?? 'fr'
  const { organization, can } = useWorkspace()
  const branches = useBranches(organization.id)
  const logo = useQuery({
    queryKey: ['org', organization.id, 'logo', organization.logo_path],
    queryFn: () => signedFileUrl(organization.logo_path!),
    enabled: Boolean(organization.logo_path),
    staleTime: 240_000,
  })
  const branchName = branches.data?.find((b) => b.id === p.filters.branchId)?.name
  const period = p.mode === 'range'
    ? `${formatDate(p.filters.from, lang)} — ${formatDate(p.filters.to, lang)}`
    : t('reports:as_of', { date: formatDate(p.filters.to, lang) })

  return (
    <div>
      <PageHeader
        title={p.title}
        description={`${organization.name} · ${organization.base_currency}`}
        actions={
          <>
            {can('reports.export') && p.csv && (
              <Button variant="outline" disabled={p.loading} onClick={() => downloadBlob(toCsv(p.csv!()), `${p.csvName}-${p.filters.to}.csv`, 'text/csv;charset=utf-8')}>
                <Download /> CSV
              </Button>
            )}
            <Button variant="outline" onClick={() => window.print()}><Printer /> {t('reports:print_pdf')}</Button>
          </>
        }
      />
      <Card className="no-print mb-4 flex flex-wrap items-end gap-3 p-3">
        {p.mode === 'range' && (
          <label className="flex flex-col gap-1 text-xs font-medium">
            {t('common:from')}
            <Input type="date" value={p.filters.from} onChange={(e) => p.onFiltersChange({ ...p.filters, from: e.target.value })} className="w-40" />
          </label>
        )}
        <label className="flex flex-col gap-1 text-xs font-medium">
          {p.mode === 'range' ? t('common:to') : t('reports:as_of_label')}
          <Input type="date" value={p.filters.to} onChange={(e) => p.onFiltersChange({ ...p.filters, to: e.target.value })} className="w-40" />
        </label>
        {(branches.data?.length ?? 0) > 1 && (
          <label className="flex flex-col gap-1 text-xs font-medium">
            {t('accounting:fields.branch')}
            <NativeSelect value={p.filters.branchId} onChange={(e) => p.onFiltersChange({ ...p.filters, branchId: e.target.value })} className="w-48">
              <option value="">{t('reports:consolidated')}</option>
              {branches.data?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </NativeSelect>
          </label>
        )}
        {p.extraFilters}
      </Card>

      {/* Printed header: organisation, report, period, currency, generation date. */}
      <div className="print-only mb-4 border-b pb-3">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-lg font-bold">{organization.legal_name || organization.name}</p>
            {organization.tax_id && <p className="text-xs">{t('app:org.fields.tax_id')}: {organization.tax_id}</p>}
            {organization.address && <p className="text-xs">{organization.address}{organization.city ? `, ${organization.city}` : ''}</p>}
          </div>
          {logo.data && <img src={logo.data} alt="" className="h-12 object-contain" />}
        </div>
        <p className="mt-3 text-base font-semibold">{p.title}</p>
        <p className="text-xs">
          {period} · {t('reports:currency')}: {organization.base_currency}
          {branchName ? ` · ${branchName}` : ` · ${t('reports:consolidated')}`}
        </p>
        <p className="text-xs">{t('reports:generated_at', { date: formatDateTime(new Date(), lang) })}</p>
      </div>

      {p.error ? (
        <ErrorState title={t('common:error_title')} message={errorMessage(p.error, t)} onRetry={p.onRetry} retryLabel={t('common:retry')} />
      ) : p.loading ? (
        <Spinner label={t('common:loading')} />
      ) : (
        <Card className="print-area overflow-hidden">{p.children}</Card>
      )}
    </div>
  )
}
