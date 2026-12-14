import { PAYMENT_STATUSES } from '@/features/billing/constants'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ArrowLeft, CheckCircle2, Eye, Search, XCircle } from 'lucide-react'
import { PageHeader } from '@/components/layout/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/ui/dialog'
import { Input, NativeSelect } from '@/components/ui/input'
import { Alert, EmptyState, ErrorState } from '@/components/ui/states'
import { Spinner } from '@/components/ui/misc'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { approvePayment, fetchPaymentDetail, fetchPaymentQueue, rejectPayment, startReview } from '@/services/admin'
import { signedUrl } from '@/services/billing'
import { errorMessage } from '@/lib/errors'
import { formatDate, formatDateTime, formatMoney } from '@/lib/format'
import { formatPhone } from '@/lib/phone'
import { AccessStateBadge, PaymentStatusBadge } from '@/features/billing/status'
import { useAdmin } from './admin-context'
import { AdminForbidden } from './admin-layout'
import { Pager, ReasonDialog } from './admin-ui'

export function PaymentsPage() {
  const { t, i18n } = useTranslation()
  const { can } = useAdmin()
  const [status, setStatus] = useState('open')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const list = useQuery({
    queryKey: ['admin', 'payments', status, query, page],
    queryFn: () => fetchPaymentQueue(status || null, query, page),
    enabled: can('platform.payments.view'),
    placeholderData: keepPreviousData,
  })
  if (!can('platform.payments.view')) return <AdminForbidden />
  const rows = list.data ?? []
  const lang = i18n.language
  return (
    <div className="space-y-5">
      <PageHeader title={t('admin:payments.title')} description={t('admin:payments.subtitle')} />
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); setPage(0); setQuery(search) }}>
        <NativeSelect className="w-48" value={status} onChange={(e) => { setPage(0); setStatus(e.target.value) }} aria-label={t('billing:fields.status')}>
          <option value="open">{t('admin:payments.open')}</option>
          <option value="">{t('admin:all')}</option>
          {PAYMENT_STATUSES.filter((s) => s !== 'draft').map((s) => <option key={s} value={s}>{t(`billing:payment_status.${s}`)}</option>)}
        </NativeSelect>
        <Input className="w-64" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('admin:payments.search_placeholder')} />
        <Button type="submit" variant="outline"><Search /> {t('admin:apply')}</Button>
      </form>
      <Card>
        <CardContent className="pt-5">
          {list.isLoading ? <Spinner /> : list.error ? <ErrorState title={t('common:error_title')} message={errorMessage(list.error, t)} /> : rows.length === 0 ? (
            <EmptyState title={t('admin:payments.empty')} />
          ) : (
            <>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('billing:fields.submitted_at')}</TableHead>
                      <TableHead>{t('billing:fields.organization')}</TableHead>
                      <TableHead>{t('billing:fields.plan')}</TableHead>
                      <TableHead>{t('billing:fields.method')}</TableHead>
                      <TableHead>{t('billing:fields.reference')}</TableHead>
                      <TableHead className="text-end">{t('billing:fields.amount')}</TableHead>
                      <TableHead>{t('billing:fields.status')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell className="whitespace-nowrap">{r.submitted_at ? formatDateTime(r.submitted_at, lang) : '—'}</TableCell>
                        <TableCell>
                          <Link to={`/admin/payments/${r.id}`} className="font-medium text-primary hover:underline dark:text-secondary">{r.organization_name}</Link>
                          <div className="text-xs text-muted-foreground">{r.merchant_name} <span dir="ltr">{formatPhone(r.merchant_phone)}</span></div>
                        </TableCell>
                        <TableCell>{r.plan_name}</TableCell>
                        <TableCell>{r.method_name}</TableCell>
                        <TableCell dir="ltr" className="font-mono text-xs">{r.transaction_reference}</TableCell>
                        <TableCell className="text-end tabular-nums">{formatMoney(Number(r.amount), r.currency, lang)}</TableCell>
                        <TableCell><PaymentStatusBadge status={r.status} /></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <Pager page={page} total={rows[0]?.total ?? 0} onPage={setPage} />
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function EvidencePreview({ path, mime }: { path: string; mime: string | null }) {
  const { t } = useTranslation()
  // Short-lived signed URL; storage policies restrict reads to the merchant and authorised admins.
  const url = useQuery({ queryKey: ['evidence', path], queryFn: () => signedUrl('payment-evidence', path, 300), staleTime: 240_000 })
  if (url.isLoading) return <Spinner />
  if (!url.data) return <Alert variant="error">{t('admin:payments.evidence_unavailable')}</Alert>
  return (
    <div className="space-y-2">
      {mime === 'application/pdf'
        ? <iframe title={t('billing:fields.proof')} src={url.data} className="h-[480px] w-full rounded border" sandbox="" />
        : <img src={url.data} alt={t('billing:fields.proof')} className="max-h-[480px] w-full rounded border object-contain" />}
      <Button asChild variant="outline" size="sm"><a href={url.data} target="_blank" rel="noreferrer noopener"><Eye /> {t('admin:payments.open_evidence')}</a></Button>
    </div>
  )
}

export function PaymentDetailPage() {
  const { id = '' } = useParams()
  const { t, i18n } = useTranslation()
  const { can } = useAdmin()
  const queryClient = useQueryClient()
  const detail = useQuery({ queryKey: ['admin', 'payment', id], queryFn: () => fetchPaymentDetail(id), enabled: can('platform.payments.view') })
  const [approveOpen, setApproveOpen] = useState(false)
  const [rejectOpen, setRejectOpen] = useState(false)
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['admin'] })
  const review = useMutation({ mutationFn: () => startReview(id), onSuccess: refresh, onError: (e) => toast.error(errorMessage(e, t)) })
  const approve = useMutation({
    mutationFn: () => approvePayment(id),
    onSuccess: async (r) => { setApproveOpen(false); toast.success(t('admin:payments.approved', { receipt: r.receipt_number })); await refresh() },
    onError: (e) => toast.error(errorMessage(e, t)),
  })
  const reject = useMutation({
    mutationFn: (reason: string) => rejectPayment(id, reason),
    onSuccess: async () => { setRejectOpen(false); toast.success(t('admin:payments.rejected')); await refresh() },
    onError: (e) => toast.error(errorMessage(e, t)),
  })

  if (!can('platform.payments.view')) return <AdminForbidden />
  if (detail.isLoading) return <Spinner label={t('common:loading')} />
  if (detail.error || !detail.data) return <ErrorState title={t('common:error_title')} message={errorMessage(detail.error, t)} />
  const d = detail.data
  const r = d.request
  const lang = i18n.language
  const open = r.status === 'pending' || r.status === 'under_review'
  const canReview = can('platform.payments.review')
  const mismatch = Number(r.amount) !== Number(r.plan_price) || r.currency !== r.plan_currency

  return (
    <div className="space-y-5">
      <Button asChild variant="ghost" size="sm"><Link to="/admin/payments"><ArrowLeft className="rtl:rotate-180" /> {t('admin:payments.title')}</Link></Button>
      <PageHeader
        title={`${d.organization.name} — ${formatMoney(Number(r.amount), r.currency, lang)}`}
        description={<PaymentStatusBadge status={r.status} />}
        actions={canReview && open && (
          <>
            {r.status === 'pending' && <Button variant="outline" loading={review.isPending} onClick={() => review.mutate()}>{t('admin:payments.start_review')}</Button>}
            <Button onClick={() => setApproveOpen(true)}><CheckCircle2 /> {t('admin:payments.approve')}</Button>
            <Button variant="destructive" onClick={() => setRejectOpen(true)}><XCircle /> {t('admin:payments.reject')}</Button>
          </>
        )}
      />
      {mismatch && <Alert variant="warning">{t('admin:payments.amount_mismatch', { expected: formatMoney(Number(r.plan_price), r.plan_currency, lang) })}</Alert>}
      {r.status === 'rejected' && r.rejection_reason && <Alert variant="error" title={t('admin:payments.rejection_reason')}>{r.rejection_reason}</Alert>}
      {d.receipt && <Alert variant="success">{t('admin:payments.receipt_issued', { receipt: d.receipt.receipt_number, end: formatDate(d.receipt.period_end, lang) })}</Alert>}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>{t('admin:payments.details')}</CardTitle></CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-muted-foreground">{t('billing:fields.merchant')}</dt><dd>{d.merchant?.full_name ?? '—'} <span dir="ltr">{formatPhone(d.merchant?.phone)}</span></dd>
              <dt className="text-muted-foreground">{t('billing:fields.organization')}</dt><dd><Link className="underline" to={`/admin/merchants/${d.organization.id}`}>{d.organization.name}</Link></dd>
              <dt className="text-muted-foreground">{t('billing:fields.plan')}</dt><dd>{d.plan.name} ({formatMoney(Number(r.plan_price), r.plan_currency, lang)})</dd>
              <dt className="text-muted-foreground">{t('billing:fields.method')}</dt><dd>{d.method.name}</dd>
              <dt className="text-muted-foreground">{t('billing:fields.amount')}</dt><dd className="tabular-nums">{formatMoney(Number(r.amount), r.currency, lang)}</dd>
              <dt className="text-muted-foreground">{t('billing:fields.reference')}</dt><dd dir="ltr" className="font-mono">{r.transaction_reference}</dd>
              <dt className="text-muted-foreground">{t('billing:fields.payment_date')}</dt><dd>{formatDate(r.payment_date, lang)}</dd>
              <dt className="text-muted-foreground">{t('billing:fields.sender_phone')}</dt><dd dir="ltr">{formatPhone(r.sender_phone) || '—'}</dd>
              <dt className="text-muted-foreground">{t('billing:fields.submitted_at')}</dt><dd>{r.submitted_at ? formatDateTime(r.submitted_at, lang) : '—'}</dd>
              <dt className="text-muted-foreground">{t('billing:fields.notes')}</dt><dd className="whitespace-pre-wrap">{r.notes || '—'}</dd>
              <dt className="text-muted-foreground">{t('admin:payments.reviewer')}</dt><dd>{d.reviewer ?? '—'}{r.decided_at && ` · ${formatDateTime(r.decided_at, lang)}`}</dd>
              <dt className="text-muted-foreground">{t('admin:payments.current_subscription')}</dt>
              <dd className="flex items-center gap-2"><AccessStateBadge state={d.subscription.state} /> {d.subscription.period_end ? formatDate(d.subscription.period_end, lang) : ''}</dd>
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>{t('billing:fields.proof')}</CardTitle></CardHeader>
          <CardContent>{r.evidence_path ? <EvidencePreview path={r.evidence_path} mime={r.evidence_mime} /> : <p className="text-sm text-muted-foreground">—</p>}</CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle>{t('admin:payments.history')}</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          {d.history.length === 0 && <p className="text-muted-foreground">—</p>}
          {d.history.map((h) => (
            <Link key={h.id} to={`/admin/payments/${h.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 hover:bg-muted">
              <span>{h.plan} · {h.submitted_at ? formatDate(h.submitted_at, lang) : '—'}</span>
              <span className="flex items-center gap-2 tabular-nums">{formatMoney(Number(h.amount), h.currency, lang)} <PaymentStatusBadge status={h.status} /></span>
            </Link>
          ))}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={approveOpen}
        onOpenChange={setApproveOpen}
        title={t('admin:payments.approve_title')}
        description={t('admin:payments.approve_text')}
        confirmLabel={t('admin:payments.approve')}
        cancelLabel={t('common:cancel')}
        loading={approve.isPending}
        onConfirm={() => approve.mutate()}
      />
      <ReasonDialog
        open={rejectOpen}
        onOpenChange={setRejectOpen}
        title={t('admin:payments.reject_title')}
        description={t('admin:payments.reject_text')}
        confirmLabel={t('admin:payments.reject')}
        destructive
        loading={reject.isPending}
        onConfirm={(reason) => reject.mutate(reason)}
      />
    </div>
  )
}
