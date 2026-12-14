import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { CalendarPlus, Lock, LockOpen } from 'lucide-react'
import { addYears, parseISO } from 'date-fns'
import { PageHeader } from '@/components/layout/page-header'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/ui/dialog'
import { Input, Textarea } from '@/components/ui/input'
import { EmptyState, ErrorState } from '@/components/ui/states'
import { Spinner } from '@/components/ui/misc'
import { FormField } from '@/components/forms/form-field'
import { useWorkspace } from '@/features/organizations/workspace-context'
import { closeFiscalYear, createFiscalYear, reopenFiscalYear, setPeriodStatus } from '@/services/accounting'
import { formatDate, formatMoney, isoDate } from '@/lib/format'
import { errorMessage } from '@/lib/errors'
import type { FiscalYear } from '@/types/domain'
import { accountingKeys, useFiscalYears } from './hooks'

export function PeriodsPage() {
  const { t, i18n } = useTranslation()
  const lang = i18n.resolvedLanguage ?? 'fr'
  const { organization, can } = useWorkspace()
  const years = useFiscalYears(organization.id)
  const queryClient = useQueryClient()
  const canManage = can('accounting.periods.manage')
  const [closing, setClosing] = useState<FiscalYear | null>(null)
  const [reopening, setReopening] = useState<FiscalYear | null>(null)
  const [reason, setReason] = useState('')
  const [newStart, setNewStart] = useState('')

  const latestEnd = years.data?.[0]?.end_date
  const suggestedStart = latestEnd ? isoDate(new Date(parseISO(latestEnd).getTime() + 86400000)) : isoDate(new Date(new Date().getFullYear(), organization.fiscal_year_start_month - 1, 1))

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['org', organization.id] })
  const onError = (e: unknown) => toast.error(errorMessage(e, t))

  const create = useMutation({
    mutationFn: () => {
      const start = newStart || suggestedStart
      return createFiscalYear(organization.id, start, isoDate(new Date(addYears(parseISO(start), 1).getTime() - 86400000)))
    },
    onSuccess: async () => { toast.success(t('accounting:periods.year_created')); setNewStart(''); await invalidate() },
    onError,
  })
  const toggle = useMutation({
    mutationFn: (p: { id: string; status: 'open' | 'closed' }) => setPeriodStatus(p.id, p.status),
    onSuccess: async () => { await queryClient.invalidateQueries({ queryKey: accountingKeys.fiscalYears(organization.id) }) },
    onError,
  })
  const close = useMutation({
    mutationFn: (y: FiscalYear) => closeFiscalYear(y.id),
    onSuccess: async (r) => {
      toast.success(t('accounting:periods.year_closed', { amount: formatMoney(r.net_result, organization.base_currency, lang) }))
      setClosing(null)
      await invalidate()
    },
    onError,
  })
  const reopen = useMutation({
    mutationFn: (y: FiscalYear) => reopenFiscalYear(y.id, reason),
    onSuccess: async () => { toast.success(t('accounting:periods.year_reopened')); setReopening(null); setReason(''); await invalidate() },
    onError,
  })

  return (
    <div>
      <PageHeader
        title={t('accounting:periods.title')}
        description={t('accounting:periods.subtitle')}
        actions={canManage && (
          <div className="flex items-end gap-2">
            <FormField label={t('accounting:periods.start')} htmlFor="fy_start" className="w-40">
              <Input type="date" value={newStart || suggestedStart} onChange={(e) => setNewStart(e.target.value)} />
            </FormField>
            <Button onClick={() => create.mutate()} loading={create.isPending}><CalendarPlus /> {t('accounting:periods.new_year')}</Button>
          </div>
        )}
      />
      {years.isLoading && <Spinner label={t('common:loading')} />}
      {years.error && <ErrorState title={t('common:error_title')} message={errorMessage(years.error, t)} />}
      {years.data?.length === 0 && <EmptyState icon={CalendarPlus} title={t('accounting:periods.empty')} />}
      <div className="space-y-4">
        {years.data?.map((y) => (
          <Card key={y.id}>
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2">
                  {y.name}
                  <Badge variant={y.status === 'open' ? 'success' : 'muted'}>{t(`accounting:periods.status.${y.status}`)}</Badge>
                </CardTitle>
                <p className="text-sm text-muted-foreground">{formatDate(y.start_date, lang)} — {formatDate(y.end_date, lang)}</p>
              </div>
              {canManage && (y.status === 'open' ? (
                <Button variant="outline" size="sm" onClick={() => setClosing(y)}><Lock /> {t('accounting:periods.close_year')}</Button>
              ) : (
                <Button variant="outline" size="sm" onClick={() => setReopening(y)}><LockOpen /> {t('accounting:periods.reopen_year')}</Button>
              ))}
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                {y.fiscal_periods.map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
                    <span className="tabular">{p.name}</span>
                    {canManage && y.status === 'open' ? (
                      <Button variant="ghost" size="icon-sm" disabled={toggle.isPending}
                        aria-label={p.status === 'open' ? t('accounting:periods.close_period') : t('accounting:periods.open_period')}
                        onClick={() => toggle.mutate({ id: p.id, status: p.status === 'open' ? 'closed' : 'open' })}>
                        {p.status === 'open' ? <LockOpen className="text-success" /> : <Lock className="text-muted-foreground" />}
                      </Button>
                    ) : p.status === 'open' ? <LockOpen className="size-4 text-success" /> : <Lock className="size-4 text-muted-foreground" />}
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <ConfirmDialog
        open={Boolean(closing)}
        onOpenChange={(o) => !o && setClosing(null)}
        title={t('accounting:periods.confirm_close_title', { name: closing?.name })}
        description={t('accounting:periods.confirm_close_text')}
        confirmLabel={t('accounting:periods.close_year')}
        cancelLabel={t('common:cancel')}
        loading={close.isPending}
        onConfirm={() => closing && close.mutate(closing)}
      />
      <ConfirmDialog
        open={Boolean(reopening)}
        onOpenChange={(o) => !o && setReopening(null)}
        title={t('accounting:periods.confirm_reopen_title', { name: reopening?.name })}
        description={t('accounting:periods.confirm_reopen_text')}
        confirmLabel={t('accounting:periods.reopen_year')}
        cancelLabel={t('common:cancel')}
        destructive
        loading={reopen.isPending}
        onConfirm={() => reopening && reason.trim() && reopen.mutate(reopening)}
      >
        <FormField label={t('accounting:detail.reason')} htmlFor="reopen_reason" required>
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} />
        </FormField>
      </ConfirmDialog>
    </div>
  )
}
