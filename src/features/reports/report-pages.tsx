import { Fragment, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import Decimal from 'decimal.js'
import { BookOpenText, ChevronLeft, ChevronRight, FileSpreadsheet, Landmark, Scale, TrendingUp } from 'lucide-react'
import { PageHeader } from '@/components/layout/page-header'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { NativeSelect } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/tabs-switch'
import { Alert, EmptyState } from '@/components/ui/states'
import { AmountCell, Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useWorkspace } from '@/features/organizations/workspace-context'
import { RequirePermission } from '@/features/common/guards'
import { useAccounts } from '@/features/accounting/hooks'
import { fetchBalanceSheet, fetchGeneralLedger, fetchIncomeStatement, fetchTrialBalance } from '@/services/reports'
import { formatAmount, formatDate, isoDate } from '@/lib/format'
import { presetRange, previousRange } from '@/lib/periods'
import { sum, toDecimal } from '@/lib/money'
import { accountName } from '@/lib/accounts'
import { cn } from '@/lib/utils'
import type { StatementRow } from '@/types/domain'
import { ReportShell, type ReportFilters } from './report-shell'

function useFilters(mode: 'range' | 'asOf') {
  const [params] = useSearchParams()
  const year = presetRange('year')
  return useState<ReportFilters>({
    from: params.get('from') ?? year.from,
    to: params.get('to') ?? (mode === 'asOf' ? isoDate(new Date()) : year.to),
    branchId: params.get('branch') ?? '',
  })
}

const REPORTS = [
  { key: 'trial_balance', path: '/app/reports/trial-balance', icon: Scale },
  { key: 'income_statement', path: '/app/reports/income-statement', icon: TrendingUp },
  { key: 'balance_sheet', path: '/app/reports/balance-sheet', icon: Landmark },
  { key: 'general_ledger', path: '/app/reports/general-ledger', icon: BookOpenText },
] as const

export function ReportsHomePage() {
  const { t } = useTranslation()
  return (
    <RequirePermission permission="reports.view">
      <PageHeader title={t('reports:title')} description={t('reports:subtitle')} />
      <div className="grid gap-3 sm:grid-cols-2">
        {REPORTS.map((r) => (
          <Link key={r.key} to={r.path}>
            <Card className="h-full transition-colors hover:border-secondary/60">
              <CardHeader className="flex-row items-start gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-md bg-accent text-accent-foreground"><r.icon className="size-5" /></div>
                <div>
                  <CardTitle>{t(`reports:${r.key}.title`)}</CardTitle>
                  <CardDescription>{t(`reports:${r.key}.description`)}</CardDescription>
                </div>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>
      <Alert variant="info" className="mt-4" title={t('reports:upcoming_title')}>
        <span className="inline-flex items-center gap-1"><FileSpreadsheet className="size-4" /> {t('reports:upcoming_text')}</span>
      </Alert>
    </RequirePermission>
  )
}

// ---------------------------------------------------------------- trial balance
export function TrialBalancePage() {
  const { t, i18n } = useTranslation()
  const lang = i18n.resolvedLanguage ?? 'fr'
  const { organization } = useWorkspace()
  const cur = organization.base_currency
  const [filters, setFilters] = useFilters('range')
  const [excludeClosing, setExcludeClosing] = useState(false)
  const q = useQuery({
    queryKey: ['report', 'tb', organization.id, filters, excludeClosing],
    queryFn: () => fetchTrialBalance({ orgId: organization.id, ...filters, branchId: filters.branchId || null, excludeClosing }),
  })
  const rows = q.data ?? []
  const col = (k: keyof (typeof rows)[number]) => sum(rows.map((r) => r[k] as Decimal.Value))
  const totals = { od: col('opening_debit'), oc: col('opening_credit'), pd: col('period_debit'), pc: col('period_credit'), cd: col('closing_debit'), cc: col('closing_credit') }
  const fmt = (v: Decimal.Value) => (toDecimal(v).isZero() ? '' : formatAmount(v, cur, lang))
  const balanced = totals.cd.equals(totals.cc) && totals.pd.equals(totals.pc)

  return (
    <RequirePermission permission="reports.view">
      <ReportShell
        title={t('reports:trial_balance.title')} filters={filters} onFiltersChange={setFilters} mode="range"
        loading={q.isLoading} error={q.error} onRetry={() => q.refetch()} csvName="trial-balance"
        extraFilters={
          <label className="flex items-center gap-2 pb-2 text-sm">
            <Checkbox checked={excludeClosing} onCheckedChange={(c) => setExcludeClosing(c === true)} /> {t('reports:trial_balance.exclude_closing')}
          </label>
        }
        csv={() => [
          [t('accounting:fields.code'), t('accounting:fields.name'), t('reports:opening_debit'), t('reports:opening_credit'), t('reports:period_debit'), t('reports:period_credit'), t('reports:closing_debit'), t('reports:closing_credit')],
          ...rows.map((r) => [r.code, accountName(r, lang), r.opening_debit, r.opening_credit, r.period_debit, r.period_credit, r.closing_debit, r.closing_credit]),
          ['', t('common:total'), totals.od.toFixed(), totals.oc.toFixed(), totals.pd.toFixed(), totals.pc.toFixed(), totals.cd.toFixed(), totals.cc.toFixed()],
        ]}
      >
        {rows.length === 0 ? <EmptyState icon={Scale} title={t('reports:no_data')} className="m-4" /> : (
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead rowSpan={2}>{t('accounting:fields.account')}</TableHead>
                <TableHead colSpan={2} className="text-center">{t('reports:opening')}</TableHead>
                <TableHead colSpan={2} className="text-center">{t('reports:movement')}</TableHead>
                <TableHead colSpan={2} className="text-center">{t('reports:closing')}</TableHead>
              </TableRow>
              <TableRow className="hover:bg-transparent">
                {Array.from({ length: 3 }).flatMap((_, i) => [
                  <TableHead key={`d${i}`} className="text-end">{t('accounting:fields.debit')}</TableHead>,
                  <TableHead key={`c${i}`} className="text-end">{t('accounting:fields.credit')}</TableHead>,
                ])}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.account_id}>
                  <TableCell>
                    <Link className="hover:underline" to={`/app/reports/general-ledger?account=${r.account_id}&from=${filters.from}&to=${filters.to}`}>
                      <span className="font-mono text-xs" dir="ltr">{r.code}</span> {accountName(r, lang)}
                    </Link>
                  </TableCell>
                  <AmountCell dir="ltr">{fmt(r.opening_debit)}</AmountCell>
                  <AmountCell dir="ltr">{fmt(r.opening_credit)}</AmountCell>
                  <AmountCell dir="ltr">{fmt(r.period_debit)}</AmountCell>
                  <AmountCell dir="ltr">{fmt(r.period_credit)}</AmountCell>
                  <AmountCell dir="ltr" className="font-medium">{fmt(r.closing_debit)}</AmountCell>
                  <AmountCell dir="ltr" className="font-medium">{fmt(r.closing_credit)}</AmountCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow className="hover:bg-transparent">
                <TableCell>{t('common:total')}</TableCell>
                {[totals.od, totals.oc, totals.pd, totals.pc, totals.cd, totals.cc].map((v, i) => <AmountCell key={i} dir="ltr">{formatAmount(v, cur, lang)}</AmountCell>)}
              </TableRow>
            </TableFooter>
          </Table>
        )}
        {rows.length > 0 && (
          <p className={cn('border-t p-3 text-sm font-medium', balanced ? 'text-success' : 'text-destructive')}>
            {balanced ? t('reports:trial_balance.balanced') : t('reports:trial_balance.unbalanced')}
          </p>
        )}
      </ReportShell>
    </RequirePermission>
  )
}

// ---------------------------------------------------------------- statements
interface Section { key: string; rows: StatementRow[]; total: Decimal }

function StatementTable({ sections, compare, compareRows, cur, lang, resultLabel, result, compareResult, valueKey }: {
  sections: Section[]; compare: boolean; compareRows: Map<string, Decimal>; cur: string; lang: string
  resultLabel?: string; result?: Decimal; compareResult?: Decimal; valueKey: 'amount' | 'balance'
}) {
  const { t } = useTranslation()
  const fmt = (v: Decimal.Value) => formatAmount(v, cur, lang)
  const rowKey = (r: StatementRow) => r.account_id ?? r.account_subtype
  return (
    <Table>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead>{t('accounting:fields.account')}</TableHead>
          <TableHead className="text-end">{t('reports:current_period')}</TableHead>
          {compare && <TableHead className="text-end">{t('reports:previous_period')}</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {sections.map((s) => (
          <Fragment key={s.key}>
            <TableRow key={`${s.key}-h`} className="bg-muted/40 hover:bg-muted/40">
              <TableCell colSpan={compare ? 3 : 2} className="font-semibold">{t(`reports:sections.${s.key}`)}</TableCell>
            </TableRow>
            {s.rows.map((r) => (
              <TableRow key={rowKey(r)}>
                <TableCell className="ps-6">
                  {r.code && <span className="font-mono text-xs" dir="ltr">{r.code} </span>}
                  {r.account_subtype === 'current_earnings' ? t('reports:current_earnings') : accountName(r, lang)}
                </TableCell>
                <AmountCell dir="ltr">{fmt(r[valueKey] ?? 0)}</AmountCell>
                {compare && <AmountCell dir="ltr" className="text-muted-foreground">{fmt(compareRows.get(rowKey(r)) ?? 0)}</AmountCell>}
              </TableRow>
            ))}
            <TableRow key={`${s.key}-t`} className="font-semibold hover:bg-transparent">
              <TableCell>{t('reports:total_of', { section: t(`reports:sections.${s.key}`) })}</TableCell>
              <AmountCell dir="ltr">{fmt(s.total)}</AmountCell>
              {compare && <AmountCell dir="ltr" className="text-muted-foreground">{fmt(sum(s.rows.map((r) => compareRows.get(rowKey(r)) ?? 0)))}</AmountCell>}
            </TableRow>
          </Fragment>
        ))}
      </TableBody>
      {resultLabel && result && (
        <TableFooter>
          <TableRow className="hover:bg-transparent">
            <TableCell>{resultLabel}</TableCell>
            <AmountCell dir="ltr" className={cn(result.isNegative() && 'text-destructive')}>{fmt(result)}</AmountCell>
            {compare && <AmountCell dir="ltr">{fmt(compareResult ?? 0)}</AmountCell>}
          </TableRow>
        </TableFooter>
      )}
    </Table>
  )
}

const IS_SECTIONS: { key: string; match: (r: StatementRow) => boolean; sign: 1 | -1 }[] = [
  { key: 'operating_revenue', match: (r) => r.account_subtype === 'operating_revenue', sign: 1 },
  { key: 'cost_of_sales', match: (r) => r.account_subtype === 'cost_of_sales', sign: -1 },
  { key: 'operating_expenses', match: (r) => ['operating_expense', 'depreciation_expense'].includes(r.account_subtype), sign: -1 },
  { key: 'other_income', match: (r) => r.account_subtype === 'other_income', sign: 1 },
  { key: 'other_expenses', match: (r) => r.account_subtype === 'other_expense', sign: -1 },
]

export function IncomeStatementPage() {
  const { t, i18n } = useTranslation()
  const lang = i18n.resolvedLanguage ?? 'fr'
  const { organization } = useWorkspace()
  const cur = organization.base_currency
  const [filters, setFilters] = useFilters('range')
  const [compare, setCompare] = useState(false)
  const prev = previousRange(filters)
  const q = useQuery({ queryKey: ['report', 'is', organization.id, filters], queryFn: () => fetchIncomeStatement({ orgId: organization.id, ...filters, branchId: filters.branchId || null }) })
  const qp = useQuery({ queryKey: ['report', 'is', organization.id, prev, filters.branchId], queryFn: () => fetchIncomeStatement({ orgId: organization.id, ...prev, branchId: filters.branchId || null }), enabled: compare })

  const build = (rows: StatementRow[]) => {
    const sections = IS_SECTIONS.map((s) => {
      const list = rows.filter(s.match)
      return { key: s.key, rows: list, total: sum(list.map((r) => r.amount)), sign: s.sign }
    })
    const gross = sections[0]!.total.minus(sections[1]!.total)
    const net = sections.reduce((acc, s) => acc.plus(s.total.times(s.sign)), new Decimal(0))
    return { sections: sections.filter((s) => s.rows.length > 0), gross, net }
  }
  const cur_ = useMemo(() => build(q.data ?? []), [q.data])
  const prev_ = useMemo(() => build(qp.data ?? []), [qp.data])
  const compareRows = useMemo(() => new Map((qp.data ?? []).map((r) => [r.account_id ?? '', toDecimal(r.amount)])), [qp.data])

  return (
    <RequirePermission permission="reports.view">
      <ReportShell
        title={t('reports:income_statement.title')} filters={filters} onFiltersChange={setFilters} mode="range"
        loading={q.isLoading} error={q.error} onRetry={() => q.refetch()} csvName="income-statement"
        extraFilters={<label className="flex items-center gap-2 pb-2 text-sm"><Checkbox checked={compare} onCheckedChange={(c) => setCompare(c === true)} /> {t('reports:compare_previous')}</label>}
        csv={() => [
          [t('accounting:fields.code'), t('accounting:fields.name'), t('reports:section'), t('reports:current_period'), ...(compare ? [t('reports:previous_period')] : [])],
          ...cur_.sections.flatMap((s) => s.rows.map((r) => [r.code, accountName(r, lang), t(`reports:sections.${s.key}`), toDecimal(r.amount).toFixed(), ...(compare ? [(compareRows.get(r.account_id ?? '') ?? new Decimal(0)).toFixed()] : [])])),
          ['', t('reports:net_result'), '', cur_.net.toFixed(), ...(compare ? [prev_.net.toFixed()] : [])],
        ]}
      >
        {(q.data?.length ?? 0) === 0 ? <EmptyState icon={TrendingUp} title={t('reports:no_data')} className="m-4" /> : (
          <>
            <StatementTable sections={cur_.sections} compare={compare} compareRows={compareRows} cur={cur} lang={lang}
              resultLabel={cur_.net.isNegative() ? t('reports:net_loss') : t('reports:net_profit')} result={cur_.net} compareResult={prev_.net} valueKey="amount" />
            <p className="border-t p-3 text-sm text-muted-foreground">{t('reports:income_statement.gross_profit')}: <span dir="ltr" className="font-medium text-foreground tabular">{formatAmount(cur_.gross, cur, lang)}</span></p>
          </>
        )}
      </ReportShell>
    </RequirePermission>
  )
}

const BS_SECTIONS: { key: string; match: (r: StatementRow) => boolean }[] = [
  { key: 'current_assets', match: (r) => r.account_type === 'asset' && ['cash', 'bank', 'receivable', 'inventory', 'current_asset'].includes(r.account_subtype) },
  { key: 'non_current_assets', match: (r) => r.account_type === 'asset' && ['fixed_asset', 'accumulated_depreciation', 'non_current_asset'].includes(r.account_subtype) },
  { key: 'current_liabilities', match: (r) => r.account_type === 'liability' && r.account_subtype !== 'non_current_liability' },
  { key: 'non_current_liabilities', match: (r) => r.account_subtype === 'non_current_liability' },
  { key: 'equity', match: (r) => r.account_type === 'equity' },
]

export function BalanceSheetPage() {
  const { t, i18n } = useTranslation()
  const lang = i18n.resolvedLanguage ?? 'fr'
  const { organization } = useWorkspace()
  const cur = organization.base_currency
  const [filters, setFilters] = useFilters('asOf')
  const [compare, setCompare] = useState(false)
  const prevDate = `${Number(filters.to.slice(0, 4)) - 1}${filters.to.slice(4)}`
  const q = useQuery({ queryKey: ['report', 'bs', organization.id, filters.to, filters.branchId], queryFn: () => fetchBalanceSheet(organization.id, filters.to, filters.branchId || null) })
  const qp = useQuery({ queryKey: ['report', 'bs', organization.id, prevDate, filters.branchId], queryFn: () => fetchBalanceSheet(organization.id, prevDate, filters.branchId || null), enabled: compare })

  const rows = (q.data ?? []).filter((r) => r.account_subtype !== 'current_earnings' || !toDecimal(r.balance).isZero())
  const sections = BS_SECTIONS.map((s) => {
    const list = rows.filter(s.match)
    return { key: s.key, rows: list, total: sum(list.map((r) => r.balance)) }
  }).filter((s) => s.rows.length > 0)
  const assets = sum(rows.filter((r) => r.account_type === 'asset').map((r) => r.balance))
  const liabEq = sum(rows.filter((r) => r.account_type !== 'asset').map((r) => r.balance))
  const compareRows = new Map((qp.data ?? []).map((r) => [r.account_id ?? r.account_subtype, toDecimal(r.balance)]))

  return (
    <RequirePermission permission="reports.view">
      <ReportShell
        title={t('reports:balance_sheet.title')} filters={filters} onFiltersChange={setFilters} mode="asOf"
        loading={q.isLoading} error={q.error} onRetry={() => q.refetch()} csvName="balance-sheet"
        extraFilters={<label className="flex items-center gap-2 pb-2 text-sm"><Checkbox checked={compare} onCheckedChange={(c) => setCompare(c === true)} /> {t('reports:compare_prior_year', { date: formatDate(prevDate, lang) })}</label>}
        csv={() => [
          [t('accounting:fields.code'), t('accounting:fields.name'), t('reports:section'), t('reports:balance')],
          ...sections.flatMap((s) => s.rows.map((r) => [r.code ?? '', r.account_subtype === 'current_earnings' ? t('reports:current_earnings') : accountName(r, lang), t(`reports:sections.${s.key}`), toDecimal(r.balance).toFixed()])),
          ['', t('reports:balance_sheet.total_assets'), '', assets.toFixed()],
          ['', t('reports:balance_sheet.total_liabilities_equity'), '', liabEq.toFixed()],
        ]}
      >
        {rows.length === 0 ? <EmptyState icon={Landmark} title={t('reports:no_data')} className="m-4" /> : (
          <>
            <StatementTable sections={sections} compare={compare} compareRows={compareRows} cur={cur} lang={lang} valueKey="balance" />
            <div className="grid gap-2 border-t p-3 text-sm sm:grid-cols-2">
              <p>{t('reports:balance_sheet.total_assets')}: <span dir="ltr" className="font-semibold tabular">{formatAmount(assets, cur, lang)}</span></p>
              <p>{t('reports:balance_sheet.total_liabilities_equity')}: <span dir="ltr" className="font-semibold tabular">{formatAmount(liabEq, cur, lang)}</span></p>
              <p className={cn('font-medium sm:col-span-2', assets.equals(liabEq) ? 'text-success' : 'text-destructive')}>
                {assets.equals(liabEq) ? t('reports:balance_sheet.balanced') : t('reports:balance_sheet.unbalanced')}
              </p>
            </div>
          </>
        )}
      </ReportShell>
    </RequirePermission>
  )
}

// ---------------------------------------------------------------- general ledger
const GL_PAGE = 100

export function GeneralLedgerPage() {
  const { t, i18n } = useTranslation()
  const lang = i18n.resolvedLanguage ?? 'fr'
  const { organization } = useWorkspace()
  const cur = organization.base_currency
  const [params, setParams] = useSearchParams()
  const [filters, setFilters] = useFilters('range')
  const [page, setPage] = useState(0)
  const accounts = useAccounts(organization.id)
  const accountId = params.get('account') ?? ''
  const q = useQuery({
    queryKey: ['report', 'gl', organization.id, accountId, filters, page],
    queryFn: () => fetchGeneralLedger({ orgId: organization.id, ...filters, branchId: filters.branchId || null, accountId, limit: GL_PAGE, offset: page * GL_PAGE }),
    enabled: Boolean(accountId),
  })
  const data = q.data
  const pages = data ? Math.max(1, Math.ceil(data.total_count / GL_PAGE)) : 1

  return (
    <RequirePermission permission="reports.view">
      <ReportShell
        title={data ? `${t('reports:general_ledger.title')} — ${data.account.code} ${accountName(data.account, lang)}` : t('reports:general_ledger.title')}
        filters={filters} onFiltersChange={(f) => { setFilters(f); setPage(0) }} mode="range"
        loading={Boolean(accountId) && q.isLoading} error={q.error} onRetry={() => q.refetch()} csvName="general-ledger"
        extraFilters={
          <label className="flex min-w-64 flex-1 flex-col gap-1 text-xs font-medium">
            {t('accounting:fields.account')}
            <NativeSelect value={accountId} onChange={(e) => { setParams({ account: e.target.value }); setPage(0) }}>
              <option value="">{t('accounting:editor.choose_account')}</option>
              {(accounts.data ?? []).filter((a) => a.is_postable).map((a) => <option key={a.id} value={a.id}>{a.code} · {accountName(a, lang)}</option>)}
            </NativeSelect>
          </label>
        }
        csv={data ? () => [
          [t('accounting:fields.date'), t('accounting:fields.number'), t('accounting:fields.description'), t('accounting:fields.debit'), t('accounting:fields.credit'), t('reports:balance')],
          ['', '', t('reports:opening_balance'), '', '', toDecimal(data.opening_balance).toFixed()],
          ...data.lines.map((l) => [l.entry_date, l.entry_number, l.description || l.entry_description, toDecimal(l.base_debit).toFixed(), toDecimal(l.base_credit).toFixed(), toDecimal(l.running_balance).toFixed()]),
          ['', '', t('reports:closing_balance'), toDecimal(data.total_debit).toFixed(), toDecimal(data.total_credit).toFixed(), toDecimal(data.closing_balance).toFixed()],
        ] : undefined}
      >
        {!accountId ? <EmptyState icon={BookOpenText} title={t('reports:general_ledger.choose')} className="m-4" /> : data && (
          <>
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>{t('accounting:fields.date')}</TableHead>
                  <TableHead>{t('accounting:fields.number')}</TableHead>
                  <TableHead>{t('accounting:fields.description')}</TableHead>
                  <TableHead className="text-end">{t('accounting:fields.debit')}</TableHead>
                  <TableHead className="text-end">{t('accounting:fields.credit')}</TableHead>
                  <TableHead className="text-end">{t('reports:balance')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow className="bg-muted/30 font-medium hover:bg-muted/30">
                  <TableCell colSpan={5}>{t('reports:opening_balance')}</TableCell>
                  <AmountCell dir="ltr">{formatAmount(data.opening_balance, cur, lang)}</AmountCell>
                </TableRow>
                {data.lines.map((l) => (
                  <TableRow key={`${l.entry_id}-${l.rn}`}>
                    <TableCell className="whitespace-nowrap">{formatDate(l.entry_date, lang)}</TableCell>
                    <TableCell className="font-mono text-xs" dir="ltr"><Link className="hover:underline" to={`/app/accounting/journals/${l.entry_id}`}>{l.entry_number}</Link></TableCell>
                    <TableCell className="max-w-80 truncate">{l.description || l.entry_description}</TableCell>
                    <AmountCell dir="ltr">{toDecimal(l.base_debit).isZero() ? '' : formatAmount(l.base_debit, cur, lang)}</AmountCell>
                    <AmountCell dir="ltr">{toDecimal(l.base_credit).isZero() ? '' : formatAmount(l.base_credit, cur, lang)}</AmountCell>
                    <AmountCell dir="ltr">{formatAmount(l.running_balance, cur, lang)}</AmountCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={3}>{t('reports:closing_balance')}</TableCell>
                  <AmountCell dir="ltr">{formatAmount(data.total_debit, cur, lang)}</AmountCell>
                  <AmountCell dir="ltr">{formatAmount(data.total_credit, cur, lang)}</AmountCell>
                  <AmountCell dir="ltr">{formatAmount(data.closing_balance, cur, lang)}</AmountCell>
                </TableRow>
              </TableFooter>
            </Table>
            {pages > 1 && (
              <div className="no-print flex items-center justify-end gap-2 border-t p-2 text-sm">
                <Button variant="outline" size="icon-sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)} aria-label={t('common:previous')}><ChevronLeft className="rtl:rotate-180" /></Button>
                <span className="tabular">{page + 1} / {pages}</span>
                <Button variant="outline" size="icon-sm" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)} aria-label={t('common:next')}><ChevronRight className="rtl:rotate-180" /></Button>
              </div>
            )}
          </>
        )}
      </ReportShell>
    </RequirePermission>
  )
}
