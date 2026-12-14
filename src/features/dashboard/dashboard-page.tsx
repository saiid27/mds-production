import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip as RTooltip, XAxis, YAxis,
} from 'recharts'
import {
  ArrowDownRight, ArrowUpRight, BookOpen, ClipboardCheck, FilePlus2, Landmark, LineChart as LineIcon, Scale, TrendingUp, Wallet,
} from 'lucide-react'
import Decimal from 'decimal.js'
import { PageHeader } from '@/components/layout/page-header'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input, NativeSelect } from '@/components/ui/input'
import { StatCard } from '@/components/charts/stat-card'
import { EmptyState, ErrorState } from '@/components/ui/states'
import { Badge } from '@/components/ui/badge'
import { useWorkspace } from '@/features/organizations/workspace-context'
import { useProfile } from '@/features/organizations/use-workspace'
import { fetchDashboard } from '@/services/reports'
import { formatCompact, formatDate, formatMoney, formatPercent } from '@/lib/format'
import { presetRange, previousRange, type DateRange, type PeriodPreset } from '@/lib/periods'
import { toDecimal } from '@/lib/money'
import { accountName } from '@/lib/accounts'
import { errorMessage } from '@/lib/errors'
import type { DashboardSummary } from '@/types/domain'

const CHART_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-6)', '#64748b', '#14b8a6']

function profitOf(d: DashboardSummary | undefined) {
  if (!d) return { revenue: new Decimal(0), gross: new Decimal(0), net: new Decimal(0), expenses: new Decimal(0) }
  const pl = d.profit_and_loss
  const revenue = toDecimal(pl.revenue)
  const gross = revenue.minus(toDecimal(pl.cost_of_sales))
  const expenses = toDecimal(pl.cost_of_sales).plus(toDecimal(pl.operating_expenses)).plus(toDecimal(pl.other_expenses))
  const net = revenue.plus(toDecimal(pl.other_income)).minus(expenses)
  return { revenue, gross, net, expenses }
}

function change(current: Decimal, previous: Decimal): Decimal | null {
  if (previous.isZero()) return null
  return current.minus(previous).dividedBy(previous.abs())
}

export function DashboardPage() {
  const { t, i18n } = useTranslation()
  const lang = i18n.resolvedLanguage ?? 'fr'
  const navigate = useNavigate()
  const { organization, branchId, can } = useWorkspace()
  const profile = useProfile()
  const [preset, setPreset] = useState<PeriodPreset>('year')
  const [custom, setCustom] = useState<DateRange>(presetRange('month'))
  const range = preset === 'custom' ? custom : presetRange(preset)
  const prev = previousRange(range)
  const canReports = can('reports.view')
  const cur = organization.base_currency

  const current = useQuery({
    queryKey: ['dashboard', organization.id, range, branchId],
    queryFn: () => fetchDashboard({ orgId: organization.id, ...range, branchId }),
    enabled: canReports,
  })
  const previous = useQuery({
    queryKey: ['dashboard', organization.id, prev, branchId],
    queryFn: () => fetchDashboard({ orgId: organization.id, ...prev, branchId }),
    enabled: canReports && Boolean(current.data?.has_data),
  })

  const p = profitOf(current.data)
  const pp = profitOf(previous.data)
  const money = (v: Decimal.Value) => formatMoney(v, cur, lang)
  const pos = current.data?.position

  const monthly = useMemo(
    () => (current.data?.monthly ?? []).map((m) => ({
      month: m.month,
      revenue: toDecimal(m.revenue).toNumber(),
      expenses: toDecimal(m.expenses).toNumber(),
      cash_in: toDecimal(m.cash_in).toNumber(),
      cash_out: toDecimal(m.cash_out).toNumber(),
      net: toDecimal(m.revenue).minus(toDecimal(m.expenses)).toNumber(),
    })),
    [current.data],
  )
  const distribution = useMemo(
    () => (current.data?.expense_distribution ?? []).map((e) => ({ name: accountName(e, lang), value: toDecimal(e.amount).toNumber() })),
    [current.data, lang],
  )

  const delta = (c: Decimal, pv: Decimal) => {
    const ch = previous.data ? change(c, pv) : null
    return ch === null ? undefined : `${ch.isNegative() ? '▼' : '▲'} ${formatPercent(ch.abs(), lang)} ${t('app:dashboard.vs_previous')}`
  }

  const greeting = profile.data?.full_name ? t('app:dashboard.greeting', { name: profile.data.full_name.split(' ')[0] }) : t('app:dashboard.title')

  return (
    <div>
      <PageHeader
        title={greeting}
        description={organization.name}
        actions={
          canReports && (
            <div className="flex flex-wrap items-center gap-2">
              <NativeSelect aria-label={t('app:dashboard.period')} value={preset} onChange={(e) => setPreset(e.target.value as PeriodPreset)} className="w-40">
                {(['today', 'week', 'month', 'quarter', 'year', 'custom'] as const).map((k) => <option key={k} value={k}>{t(`app:periods.${k}`)}</option>)}
              </NativeSelect>
              {preset === 'custom' && (
                <>
                  <Input type="date" aria-label={t('common:from')} value={custom.from} onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))} className="w-40" />
                  <Input type="date" aria-label={t('common:to')} value={custom.to} onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))} className="w-40" />
                </>
              )}
            </div>
          )
        }
      />

      {!canReports ? (
        <EmptyState icon={BookOpen} title={t('app:dashboard.limited_title')} description={t('app:dashboard.limited_text')} />
      ) : current.error ? (
        <ErrorState title={t('common:error_title')} message={errorMessage(current.error, t)} onRetry={() => current.refetch()} retryLabel={t('common:retry')} />
      ) : current.data && !current.data.has_data ? (
        <EmptyState
          icon={LineIcon}
          title={t('app:dashboard.empty_title')}
          description={t('app:dashboard.empty_text')}
          action={
            can('accounting.journal.create') && (
              <div className="flex flex-wrap justify-center gap-2">
                <Button onClick={() => navigate('/app/accounting/journals/new?type=opening')}><FilePlus2 /> {t('app:dashboard.enter_opening')}</Button>
                <Button variant="outline" onClick={() => navigate('/app/accounting/accounts')}>{t('app:dashboard.review_accounts')}</Button>
              </div>
            )
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard loading={current.isLoading} label={t('app:kpi.revenue')} value={money(p.revenue)} icon={TrendingUp} hint={delta(p.revenue, pp.revenue)} />
            <StatCard loading={current.isLoading} label={t('app:kpi.expenses')} value={money(p.expenses)} icon={ArrowDownRight} hint={delta(p.expenses, pp.expenses)} />
            <StatCard loading={current.isLoading} label={t('app:kpi.net_profit')} value={money(p.net)} icon={ArrowUpRight} tone={p.net.isNegative() ? 'negative' : 'positive'}
              hint={p.revenue.isZero() ? undefined : `${t('app:kpi.net_margin')} ${formatPercent(p.net.dividedBy(p.revenue), lang)}`} />
            <StatCard loading={current.isLoading} label={t('app:kpi.gross_profit')} value={money(p.gross)} icon={Scale}
              hint={p.revenue.isZero() ? undefined : `${t('app:kpi.gross_margin')} ${formatPercent(p.gross.dividedBy(p.revenue), lang)}`} />
            <StatCard loading={current.isLoading} label={t('app:kpi.cash')} value={money(pos?.cash ?? 0)} icon={Wallet} />
            <StatCard loading={current.isLoading} label={t('app:kpi.bank')} value={money(pos?.bank ?? 0)} icon={Landmark} />
            <StatCard loading={current.isLoading} label={t('app:kpi.receivables')} value={money(pos?.receivables ?? 0)} />
            <StatCard loading={current.isLoading} label={t('app:kpi.payables')} value={money(pos?.payables ?? 0)} />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader><CardTitle>{t('app:dashboard.revenue_vs_expenses')}</CardTitle></CardHeader>
              <CardContent className="h-72" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthly}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" />
                    <YAxis tickFormatter={(v: number) => formatCompact(v, lang)} tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" width={48} />
                    <RTooltip formatter={(v) => money(Number(v))} contentStyle={{ background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8 }} />
                    <Legend />
                    <Bar dataKey="revenue" name={t('app:kpi.revenue')} fill="var(--chart-1)" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="expenses" name={t('app:kpi.expenses')} fill="var(--chart-2)" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>{t('app:dashboard.expense_distribution')}</CardTitle></CardHeader>
              <CardContent className="h-72" dir="ltr">
                {distribution.length === 0 ? (
                  <p className="pt-10 text-center text-sm text-muted-foreground">{t('app:dashboard.no_expenses')}</p>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={distribution} dataKey="value" nameKey="name" innerRadius={50} outerRadius={85} paddingAngle={2}>
                        {distribution.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                      </Pie>
                      <RTooltip formatter={(v) => money(Number(v))} contentStyle={{ background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8 }} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                    </PieChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader><CardTitle>{t('app:dashboard.cash_flow')}</CardTitle></CardHeader>
              <CardContent className="h-64" dir="ltr">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={monthly}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" />
                    <YAxis tickFormatter={(v: number) => formatCompact(v, lang)} tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" width={48} />
                    <RTooltip formatter={(v) => money(Number(v))} contentStyle={{ background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8 }} />
                    <Legend />
                    <Line type="monotone" dataKey="cash_in" name={t('app:dashboard.cash_in')} stroke="var(--chart-1)" strokeWidth={2} dot={false} />
                    <Line type="monotone" dataKey="cash_out" name={t('app:dashboard.cash_out')} stroke="var(--chart-5)" strokeWidth={2} dot={false} />
                    <Line type="monotone" dataKey="net" name={t('app:kpi.net_profit')} stroke="var(--chart-2)" strokeWidth={2} strokeDasharray="4 3" dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle>{t('app:dashboard.position')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                {([
                  ['total_assets', pos?.total_assets],
                  ['total_liabilities', pos?.total_liabilities],
                  ['equity', pos?.equity],
                  ['inventory', pos?.inventory],
                  ['tax_liabilities', pos?.tax_liabilities],
                ] as const).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-2 border-b pb-2 last:border-0">
                    <span className="text-muted-foreground">{t(`app:kpi.${k}`)}</span>
                    <span className="font-medium tabular" dir="ltr">{money(v ?? 0)}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle>{t('app:dashboard.recent_entries')}</CardTitle>
                <Button asChild variant="link" size="sm"><Link to="/app/accounting/journals">{t('common:view_all')}</Link></Button>
              </CardHeader>
              <CardContent className="divide-y">
                {(current.data?.recent_entries ?? []).map((e) => (
                  <Link key={e.id} to={`/app/accounting/journals/${e.id}`} className="flex items-center justify-between gap-3 py-2 text-sm hover:bg-muted/40">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{e.description}</p>
                      <p className="text-xs text-muted-foreground">{e.entry_number} · {formatDate(e.entry_date, lang)}</p>
                    </div>
                    <span className="shrink-0 tabular" dir="ltr">{money(e.amount)}</span>
                  </Link>
                ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>{t('app:dashboard.pending_approvals')}</CardTitle></CardHeader>
              <CardContent>
                <div className="flex items-center gap-3">
                  <ClipboardCheck className="size-8 text-secondary" />
                  <p className="text-3xl font-semibold tabular">{current.data?.pending_approvals ?? 0}</p>
                </div>
                {Boolean(current.data?.pending_approvals) && (
                  <Button asChild variant="outline" size="sm" className="mt-3">
                    <Link to="/app/accounting/journals?status=pending_approval">{t('app:dashboard.review')}</Link>
                  </Button>
                )}
                <div className="mt-4 rounded-md bg-muted/50 p-3 text-xs text-muted-foreground">
                  <Badge variant="muted" className="mb-1">{t('app:dashboard.coming_title')}</Badge>
                  <p>{t('app:dashboard.coming_text')}</p>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </div>
  )
}
