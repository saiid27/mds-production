import { PaymentMethodDetails } from './payment-method-details'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Bell, CheckCircle2, CreditCard, Gift, Printer, ReceiptText, ShieldAlert, Smartphone, Upload, XCircle } from 'lucide-react'
import { PageHeader } from '@/components/layout/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/ui/dialog'
import { Alert, EmptyState, ErrorState } from '@/components/ui/states'
import { Spinner } from '@/components/ui/misc'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useWorkspace } from '@/features/organizations/workspace-context'
import { useProfile } from '@/features/organizations/use-workspace'
import {
  cancelPaymentRequest, daysLeft, markNotificationsRead, planName, startFreeTrial, type MerchantNotification, type SubscriptionReceipt,
} from '@/services/billing'
import { formatDate, formatDateTime, formatMoney } from '@/lib/format'
import { errorMessage } from '@/lib/errors'
import type { Paper } from '@/lib/printing/types'
import { usePrint } from '@/features/printing/use-print'
import { AccessStateBadge, PaymentStatusBadge } from './status'
import { useBillingOverview, useNotifications, usePaymentMethods, usePaymentRequests, usePlans, useReceipts } from './use-billing'
import { subscriptionReceiptData } from './receipt-print'

export function BillingPage() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const { organization } = useWorkspace()
  const overview = useBillingOverview(organization.id)
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const billing = overview.data
  const canManage = Boolean(billing?.can_manage)
  const plans = usePlans()
  const methods = usePaymentMethods()
  const requests = usePaymentRequests(organization.id, canManage)
  const receipts = useReceipts(organization.id, canManage)
  const notifications = useNotifications(organization.id, canManage)
  const [confirmTrial, setConfirmTrial] = useState(false)
  const [cancelId, setCancelId] = useState<string | null>(null)

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['org', organization.id] })
  const trial = useMutation({
    mutationFn: () => startFreeTrial(organization.id),
    onSuccess: async (r) => {
      setConfirmTrial(false)
      toast.success(t('billing:trial.started', { date: formatDate(r.ends_at, lang) }))
      await refresh()
      navigate('/app')
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  })
  const cancel = useMutation({
    mutationFn: (id: string) => cancelPaymentRequest(id),
    onSuccess: async () => {
      setCancelId(null)
      toast.success(t('billing:requests.cancelled'))
      await refresh()
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  })
  const markRead = useMutation({ mutationFn: () => markNotificationsRead(organization.id), onSuccess: refresh })

  if (overview.isLoading) return <Spinner label={t('common:loading')} />
  if (overview.error || !billing) return <ErrorState title={t('common:error_title')} message={errorMessage(overview.error, t)} onRetry={() => void overview.refetch()} retryLabel={t('common:retry')} />

  const planById = new Map((plans.data ?? []).map((p) => [p.id, p]))
  const methodById = new Map((methods.data ?? []).map((m) => [m.id, m]))
  const unread = (notifications.data ?? []).filter((n) => !n.read_at)

  return (
    <div className="space-y-5">
      <PageHeader title={t('billing:title')} description={t('billing:subtitle')} />

      {/* Status */}
      <Card>
        <CardContent className="grid gap-4 pt-5 sm:grid-cols-2 lg:grid-cols-4">
          <div><p className="text-xs text-muted-foreground">{t('billing:fields.status')}</p><AccessStateBadge state={billing.state} /></div>
          <div><p className="text-xs text-muted-foreground">{t('billing:fields.plan')}</p><p className="font-medium">{billing.plan ? planName(billing.plan, lang) : '—'}</p></div>
          <div><p className="text-xs text-muted-foreground">{t('billing:fields.expires_at')}</p><p className="font-medium">{billing.period_end ? formatDate(billing.period_end, lang) : '—'}</p></div>
          <div>
            <p className="text-xs text-muted-foreground">{t('billing:fields.days_left')}</p>
            <p className="font-medium tabular-nums">{billing.state === 'active' || billing.state === 'trial' ? daysLeft(billing.period_end) : '—'}</p>
          </div>
        </CardContent>
      </Card>

      {!canManage && <Alert variant="info">{t('billing:not_manager')}</Alert>}

      {/* Notifications */}
      {canManage && unread.length > 0 && (
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2"><Bell className="size-4" /> {t('billing:notifications.title')}</CardTitle>
            <Button size="sm" variant="ghost" loading={markRead.isPending} onClick={() => markRead.mutate()}>{t('billing:notifications.mark_read')}</Button>
          </CardHeader>
          <CardContent className="space-y-2">
            {unread.map((n) => <NotificationRow key={n.id} n={n} />)}
          </CardContent>
        </Card>
      )}

      {billing.state === 'suspended' && <Alert variant="error" title={t('billing:required.suspended_title')}>{t('billing:required.suspended_text')}</Alert>}

      {/* Getting started: free trial or paid */}
      {canManage && (billing.state === 'none' || billing.state === 'expired' || billing.state === 'trial' || billing.state === 'active') && (
        <div className="grid gap-4 md:grid-cols-2">
          {billing.state === 'none' && (
            <Card className={billing.trial_eligible ? 'border-info/40' : ''}>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Gift className="size-4" /> {t('billing:trial.title')}</CardTitle>
                <CardDescription>{t('billing:trial.text')}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {!billing.is_owner ? (
                  <p className="text-sm text-muted-foreground">{t('billing:trial.owner_only')}</p>
                ) : !billing.phone_verified ? (
                  <Alert variant="warning" title={t('billing:trial.verify_phone_title')}>
                    {t('billing:trial.verify_phone_text')}{' '}
                    <Link to="/app/settings" className="underline"><Smartphone className="inline size-3.5" /> {t('billing:trial.verify_phone_link')}</Link>
                  </Alert>
                ) : billing.trial_eligible ? (
                  <Button onClick={() => setConfirmTrial(true)}><Gift /> {t('billing:trial.start')}</Button>
                ) : (
                  <p className="text-sm text-muted-foreground">{t('billing:trial.not_eligible')}</p>
                )}
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><CreditCard className="size-4" /> {billing.state === 'active' || billing.state === 'trial' ? t('billing:paid.renew_title') : t('billing:paid.title')}</CardTitle>
              <CardDescription>{t('billing:paid.text')}</CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild variant="secondary"><Link to="/app/billing/pay"><Upload /> {t('billing:paid.submit_payment')}</Link></Button>
              {billing.open_requests > 0 && <p className="mt-2 text-xs text-muted-foreground">{t('billing:paid.open_requests', { count: billing.open_requests })}</p>}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Plans */}
      <Card>
        <CardHeader><CardTitle>{t('billing:plans.title')}</CardTitle><CardDescription>{t('billing:plans.text')}</CardDescription></CardHeader>
        <CardContent>
          {plans.isLoading ? <Spinner /> : (plans.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('billing:plans.none')}</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {plans.data!.map((p) => (
                <div key={p.id} className="flex flex-col gap-2 rounded-lg border p-4">
                  <p className="font-semibold">{planName(p, lang)}</p>
                  <p className="text-2xl font-bold tabular-nums">{formatMoney(p.price, p.currency, lang)}</p>
                  <p className="text-xs text-muted-foreground">{t(`billing:periods.${p.billing_period}`)}{p.billing_period === 'custom' && ` · ${p.duration_months ? t('billing:plans.months', { count: p.duration_months }) : t('billing:plans.days', { count: p.duration_days ?? 0 })}`}</p>
                  {p.description && <p className="text-sm text-muted-foreground">{p.description}</p>}
                  {p.features.length > 0 && (
                    <ul className="space-y-1 text-sm">
                      {p.features.map((f) => <li key={f} className="flex items-start gap-1.5"><CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" /> {f}</li>)}
                    </ul>
                  )}
                  {canManage && billing.state !== 'suspended' && (
                    <Button asChild size="sm" className="mt-auto"><Link to={`/app/billing/pay?plan=${p.id}`}>{t('billing:plans.choose')}</Link></Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{t('billing:methods.title')}</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {methods.isLoading ? <Spinner /> : methods.error ? <ErrorState title={t('common:error_title')} message={errorMessage(methods.error, t)} /> : !methods.data?.length ? <p>{t('billing:methods.none')}</p> : methods.data.map(m => <section key={m.id}><h3 className="mb-2 font-semibold">{m.name}</h3><PaymentMethodDetails method={m} /></section>)}
        </CardContent>
      </Card>

      {/* Payment requests */}
      {canManage && (
        <Card>
          <CardHeader><CardTitle>{t('billing:requests.title')}</CardTitle></CardHeader>
          <CardContent>
            {requests.isLoading ? <Spinner /> : (requests.data ?? []).length === 0 ? (
              <EmptyState icon={ReceiptText} title={t('billing:requests.empty')} />
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('billing:fields.submitted_at')}</TableHead>
                      <TableHead>{t('billing:fields.plan')}</TableHead>
                      <TableHead>{t('billing:fields.method')}</TableHead>
                      <TableHead>{t('billing:fields.reference')}</TableHead>
                      <TableHead className="text-end">{t('billing:fields.amount')}</TableHead>
                      <TableHead>{t('billing:fields.status')}</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {requests.data!.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell className="whitespace-nowrap">{formatDateTime(r.submitted_at ?? r.created_at, lang)}</TableCell>
                        <TableCell>{planName(planById.get(r.plan_id), lang) || '—'}</TableCell>
                        <TableCell>{methodById.get(r.payment_method_id)?.name ?? '—'}</TableCell>
                        <TableCell dir="ltr" className="font-mono text-xs">{r.transaction_reference}</TableCell>
                        <TableCell className="text-end tabular-nums">{formatMoney(r.amount, r.currency, lang)}</TableCell>
                        <TableCell>
                          <PaymentStatusBadge status={r.status} />
                          {r.status === 'rejected' && r.rejection_reason && <p className="mt-1 max-w-xs text-xs text-destructive">{r.rejection_reason}</p>}
                        </TableCell>
                        <TableCell className="text-end">
                          {r.status === 'pending' && <Button size="sm" variant="ghost" onClick={() => setCancelId(r.id)}><XCircle /> {t('billing:requests.cancel')}</Button>}
                          {r.status === 'rejected' && (
                            <Button asChild size="sm" variant="outline"><Link to={`/app/billing/pay?plan=${r.plan_id}&correct=${r.id}`}>{t('billing:requests.correct')}</Link></Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Receipts */}
      {canManage && (receipts.data ?? []).length > 0 && (
        <Card>
          <CardHeader><CardTitle>{t('billing:receipts.title')}</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {receipts.data!.map((r) => <ReceiptRow key={r.id} receipt={r} />)}
          </CardContent>
        </Card>
      )}

      <ConfirmDialog
        open={confirmTrial}
        onOpenChange={setConfirmTrial}
        title={t('billing:trial.confirm_title')}
        description={t('billing:trial.confirm_text')}
        confirmLabel={t('billing:trial.start')}
        cancelLabel={t('common:cancel')}
        loading={trial.isPending}
        onConfirm={() => trial.mutate()}
      />
      <ConfirmDialog
        open={cancelId !== null}
        onOpenChange={(o) => !o && setCancelId(null)}
        title={t('billing:requests.cancel_title')}
        description={t('billing:requests.cancel_text')}
        confirmLabel={t('billing:requests.cancel')}
        cancelLabel={t('common:close')}
        destructive
        loading={cancel.isPending}
        onConfirm={() => cancelId && cancel.mutate(cancelId)}
      />
    </div>
  )
}

function NotificationRow({ n }: { n: MerchantNotification }) {
  const { t, i18n } = useTranslation()
  const p = n.payload as Record<string, string | number | undefined>
  const icon = n.kind === 'payment_rejected' || n.kind === 'account_suspended' ? <ShieldAlert className="size-4 text-destructive" /> : <CheckCircle2 className="size-4 text-success" />
  return (
    <div className="flex items-start gap-2 rounded-md border p-2.5 text-sm">
      {icon}
      <div className="min-w-0 flex-1">
        <p>{t(`billing:notifications.kinds.${n.kind}`, {
          receipt: p.receipt_number ?? '', date: p.period_end ? formatDate(String(p.period_end), i18n.language) : '', reason: p.reason ?? '',
          days: p.days ?? '', subject: p.subject ?? '',
        })}</p>
        <p className="text-xs text-muted-foreground">{formatDateTime(n.created_at, i18n.language)}</p>
      </div>
    </div>
  )
}

function ReceiptRow({ receipt }: { receipt: SubscriptionReceipt }) {
  const { t, i18n } = useTranslation()
  const { organization } = useWorkspace()
  const billing = useBillingOverview(organization.id)
  const profile = useProfile()
  const { print, printing } = usePrint()
  const doPrint = (paper?: Paper) => {
    const data = subscriptionReceiptData(receipt, organization.name, billing.data, t, i18n.language)
    void print('subscription_receipt', receipt.payment_request_id, { ...data, cashier: null, customer: `${organization.name}${profile.data?.full_name ? ` — ${profile.data.full_name}` : ''}` }, paper)
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3 text-sm">
      <div>
        <p className="font-medium" dir="ltr">{receipt.receipt_number}</p>
        <p className="text-xs text-muted-foreground">
          {receipt.plan_name} · {formatDate(receipt.period_start, i18n.language)} → {formatDate(receipt.period_end, i18n.language)}
        </p>
      </div>
      <div className="flex items-center gap-3">
        <span className="font-semibold tabular-nums">{formatMoney(receipt.amount, receipt.currency, i18n.language)}</span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="outline" loading={printing}><Printer /> {t('printing:print')}</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => doPrint()}>{t('printing:print_default')}</DropdownMenuItem>
            {(['a4', 'a5', '80mm', '58mm'] as const).map((p) => (
              <DropdownMenuItem key={p} onSelect={() => doPrint(p)}>{t('printing:print_on', { paper: t(`printing:paper.${p}`) })}</DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}
