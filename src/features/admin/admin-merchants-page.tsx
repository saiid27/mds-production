import { ACCESS_STATES } from '@/features/billing/constants'
import { revokeMerchantSessions } from '@/services/admin'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ArrowLeft, CalendarPlus, Lock, LockOpen, PackageCheck, Search, StickyNote, UserX } from 'lucide-react'
import { PageHeader } from '@/components/layout/page-header'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, NativeSelect, Textarea } from '@/components/ui/input'
import { EmptyState, ErrorState } from '@/components/ui/states'
import { Spinner } from '@/components/ui/misc'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { FormField } from '@/components/forms/form-field'
import {
  addMerchantNote, changePlan, extendSubscription, fetchAllPlans, fetchMerchant, fetchMerchants, setMerchantStatus, type MerchantFilters,
} from '@/services/admin'
import { errorMessage } from '@/lib/errors'
import { formatDate, formatDateTime, formatMoney } from '@/lib/format'
import { formatPhone } from '@/lib/phone'
import { AccessStateBadge, PaymentStatusBadge } from '@/features/billing/status'
import { useAdmin } from './admin-context'
import { AdminForbidden } from './admin-layout'
import { Pager, ReasonDialog } from './admin-ui'

export function MerchantsPage() {
  const { t, i18n } = useTranslation()
  const { can } = useAdmin()
  const [draft, setDraft] = useState<MerchantFilters>({})
  const [filters, setFilters] = useState<MerchantFilters>({})
  const [page, setPage] = useState(0)
  const plans = useQuery({ queryKey: ['admin', 'plans'], queryFn: fetchAllPlans, enabled: can('platform.plans.manage') })
  const list = useQuery({
    queryKey: ['admin', 'merchants', filters, page],
    queryFn: () => fetchMerchants(filters, page),
    enabled: can('platform.merchants.view'),
    placeholderData: keepPreviousData,
  })
  if (!can('platform.merchants.view')) return <AdminForbidden />
  const lang = i18n.language
  const set = (k: keyof MerchantFilters) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value })
  const rows = list.data ?? []

  return (
    <div className="space-y-5">
      <PageHeader title={t('admin:merchants.title')} description={t('admin:merchants.subtitle')} />
      <Card>
        <CardContent className="pt-5">
          <form
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
            onSubmit={(e) => { e.preventDefault(); setPage(0); setFilters(draft) }}
          >
            <FormField label={t('admin:merchants.search')} htmlFor="q" className="lg:col-span-2">
              <Input id="q" value={draft.search ?? ''} onChange={set('search')} placeholder={t('admin:merchants.search_placeholder')} />
            </FormField>
            <FormField label={t('billing:fields.status')} htmlFor="state">
              <NativeSelect id="state" value={draft.state ?? ''} onChange={set('state')}>
                <option value="">{t('admin:all')}</option>
                {ACCESS_STATES.filter((s) => s !== 'archived').map((s) => <option key={s} value={s}>{t(`billing:state.${s}`)}</option>)}
              </NativeSelect>
            </FormField>
            <FormField label={t('billing:fields.plan')} htmlFor="plan">
              <NativeSelect id="plan" value={draft.plan ?? ''} onChange={set('plan')} disabled={!plans.data}>
                <option value="">{t('admin:all')}</option>
                {(plans.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </NativeSelect>
            </FormField>
            <FormField label={t('admin:merchants.registered_from')} htmlFor="rf"><Input id="rf" type="date" value={draft.registeredFrom ?? ''} onChange={set('registeredFrom')} /></FormField>
            <FormField label={t('admin:merchants.registered_to')} htmlFor="rt"><Input id="rt" type="date" value={draft.registeredTo ?? ''} onChange={set('registeredTo')} /></FormField>
            <FormField label={t('admin:merchants.expires_from')} htmlFor="ef"><Input id="ef" type="date" value={draft.expiresFrom ?? ''} onChange={set('expiresFrom')} /></FormField>
            <FormField label={t('admin:merchants.expires_to')} htmlFor="et"><Input id="et" type="date" value={draft.expiresTo ?? ''} onChange={set('expiresTo')} /></FormField>
            <div className="flex gap-2 sm:col-span-2 lg:col-span-4">
              <Button type="submit"><Search /> {t('admin:apply')}</Button>
              <Button type="button" variant="ghost" onClick={() => { setDraft({}); setFilters({}); setPage(0) }}>{t('admin:clear')}</Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-5">
          {list.isLoading ? <Spinner /> : list.error ? <ErrorState title={t('common:error_title')} message={errorMessage(list.error, t)} /> : rows.length === 0 ? (
            <EmptyState title={t('admin:merchants.empty')} />
          ) : (
            <>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t('billing:fields.organization')}</TableHead>
                      <TableHead>{t('billing:fields.merchant')}</TableHead>
                      <TableHead>{t('billing:fields.status')}</TableHead>
                      <TableHead>{t('billing:fields.plan')}</TableHead>
                      <TableHead>{t('billing:fields.expires_at')}</TableHead>
                      <TableHead>{t('admin:merchants.registered')}</TableHead>
                      <TableHead>{t('admin:merchants.open_requests')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((m) => (
                      <TableRow key={m.organization_id}>
                        <TableCell><Link to={`/admin/merchants/${m.organization_id}`} className="font-medium text-primary hover:underline dark:text-secondary">{m.organization_name}</Link></TableCell>
                        <TableCell>{m.owner_name ?? '—'}<div className="text-xs text-muted-foreground" dir="ltr">{formatPhone(m.owner_phone)}</div></TableCell>
                        <TableCell><AccessStateBadge state={m.state} /></TableCell>
                        <TableCell>{m.plan_name ?? '—'}</TableCell>
                        <TableCell className="whitespace-nowrap">{m.period_end ? formatDate(m.period_end, lang) : '—'}</TableCell>
                        <TableCell className="whitespace-nowrap">{formatDate(m.registered_at, lang)}</TableCell>
                        <TableCell>{m.open_requests > 0 ? <Badge variant="warning">{m.open_requests}</Badge> : '0'}</TableCell>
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

type Action = 'revoke' | 'extend' | 'plan' | 'suspend' | 'restore' | null

export function MerchantDetailPage() {
  const { orgId = '' } = useParams()
  const { t, i18n } = useTranslation()
  const { can } = useAdmin()
  const queryClient = useQueryClient()
  const detail = useQuery({ queryKey: ['admin', 'merchant', orgId], queryFn: () => fetchMerchant(orgId), enabled: can('platform.merchants.view') })
  const plans = useQuery({ queryKey: ['admin', 'plans'], queryFn: fetchAllPlans, enabled: can('platform.plans.manage') || can('platform.subscriptions.manage') })
  const [action, setAction] = useState<Action>(null)
  const [days, setDays] = useState(30)
  const [planId, setPlanId] = useState('')
  const [note, setNote] = useState('')

  const done = async (msg: string) => {
    setAction(null)
    toast.success(msg)
    await queryClient.invalidateQueries({ queryKey: ['admin'] })
  }
  const run = useMutation({
    mutationFn: async ({ kind, reason }: { kind: Exclude<Action, null>; reason: string }) => {
      if (kind === 'revoke') await revokeMerchantSessions(orgId, reason)
      else if (kind === 'extend') await extendSubscription(orgId, days, reason)
      else if (kind === 'plan') await changePlan(orgId, planId, reason)
      else await setMerchantStatus(orgId, kind === 'suspend' ? 'suspended' : 'active', reason)
    },
    onSuccess: () => done(t('admin:merchants.action_done')),
    onError: (e) => toast.error(errorMessage(e, t)),
  })
  const addNote = useMutation({
    mutationFn: () => addMerchantNote(orgId, note.trim()),
    onSuccess: async () => { setNote(''); await done(t('admin:merchants.note_added')) },
    onError: (e) => toast.error(errorMessage(e, t)),
  })

  if (!can('platform.merchants.view')) return <AdminForbidden />
  if (detail.isLoading) return <Spinner label={t('common:loading')} />
  if (detail.error || !detail.data) return <ErrorState title={t('common:error_title')} message={errorMessage(detail.error, t)} />
  const d = detail.data
  const lang = i18n.language
  const suspended = d.organization.status === 'suspended'
  const canSubs = can('platform.subscriptions.manage')
  const canManage = can('platform.merchants.manage')

  return (
    <div className="space-y-5">
      <Button asChild variant="ghost" size="sm"><Link to="/admin/merchants"><ArrowLeft className="rtl:rotate-180" /> {t('admin:merchants.title')}</Link></Button>
      <PageHeader
        title={d.organization.name}
        description={<span className="flex flex-wrap items-center gap-2"><AccessStateBadge state={d.state} /> {t('admin:merchants.registered')}: {formatDate(d.organization.created_at, lang)}</span>}
        actions={
          <>
            {canSubs && <Button variant="outline" onClick={() => setAction('extend')}><CalendarPlus /> {t('admin:merchants.extend')}</Button>}
            {canSubs && <Button variant="outline" onClick={() => setAction('plan')} disabled={!plans.data}><PackageCheck /> {t('admin:merchants.change_plan')}</Button>}
            {canManage && (suspended
              ? <Button variant="secondary" onClick={() => setAction('restore')}><LockOpen /> {t('admin:merchants.restore')}</Button>
              : <Button variant="destructive" onClick={() => setAction('suspend')}><Lock /> {t('admin:merchants.suspend')}</Button>)}
            <Button variant="outline" disabled={!canManage} onClick={() => setAction('revoke')}><UserX /> {t('admin:merchants.revoke_sessions')}</Button>
          </>
        }
      />
      <p className="text-xs text-muted-foreground">{t('admin:merchants.separation_notice')}</p>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>{t('admin:merchants.identity')}</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            {d.owners.map((o) => (
              <div key={o.user_id} className="rounded-md border p-3">
                <p className="font-medium">{o.full_name ?? '—'}</p>
                <p dir="ltr" className="text-start">{formatPhone(o.phone) || '—'} {o.phone && <Badge variant={o.phone_verified ? 'success' : 'warning'}>{o.phone_verified ? t('app:settings.phone_is_verified') : t('app:settings.phone_unverified')}</Badge>}</p>
                {o.email && <p dir="ltr" className="text-start text-muted-foreground">{o.email}</p>}
                <p className="text-xs text-muted-foreground">{t('admin:merchants.last_activity')}: {o.last_sign_in_at ? formatDateTime(o.last_sign_in_at, lang) : '—'}</p>
              </div>
            ))}
            <p>{t('admin:merchants.members', { count: d.member_count })}</p>
            {d.other_organizations.length > 0 && (
              <p>{t('admin:merchants.other_orgs')}: {d.other_organizations.map((o, i) => <span key={o.id}>{i > 0 && ', '}<Link className="underline" to={`/admin/merchants/${o.id}`}>{o.name}</Link></span>)}</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>{t('admin:merchants.subscription')}</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>{t('billing:fields.plan')}: <span className="font-medium">{d.subscription?.plan_name ?? '—'}</span></p>
            <p>{t('admin:merchants.period')}: {d.subscription?.period_start ? `${formatDate(d.subscription.period_start, lang)} → ${formatDate(d.subscription.period_end, lang)}` : '—'}</p>
            <p>{t('admin:merchants.trial')}: {d.trial ? `${formatDate(d.trial.starts_at, lang)} → ${formatDate(d.trial.ends_at, lang)}` : t('admin:merchants.trial_unused')}</p>
            <h4 className="pt-2 font-medium">{t('admin:merchants.periods')}</h4>
            {d.periods.length === 0 && <p className="text-muted-foreground">—</p>}
            <ul className="space-y-1">
              {d.periods.map((p, i) => (
                <li key={i} className="flex flex-wrap justify-between gap-2 rounded border px-2 py-1">
                  <span>{t(`admin:period_kinds.${p.kind}`, { defaultValue: p.kind })}{p.plan && ` · ${p.plan}`}</span>
                  <span className="text-muted-foreground">{formatDate(p.starts_at, lang)} → {formatDate(p.ends_at, lang)}</span>
                  {p.reason && <span className="w-full text-xs text-muted-foreground">{p.reason}</span>}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>{t('admin:merchants.payments')}</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {d.payments.length === 0 && <p className="text-muted-foreground">—</p>}
            {d.payments.map((p) => (
              <Link key={p.id} to={`/admin/payments/${p.id}`} className="flex items-center justify-between gap-2 rounded-md border p-2 hover:bg-muted">
                <span>{p.plan} · {p.submitted_at ? formatDate(p.submitted_at, lang) : '—'}</span>
                <span className="flex items-center gap-2 tabular-nums">{formatMoney(Number(p.amount), p.currency, lang)} <PaymentStatusBadge status={p.status} /></span>
              </Link>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>{t('admin:merchants.status_history')}</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {d.suspensions.length === 0 && <p className="text-muted-foreground">—</p>}
            {d.suspensions.map((s, i) => (
              <div key={i} className="rounded-md border p-2">
                <p className="font-medium">{t(`admin:suspension_actions.${s.action}`, { defaultValue: s.action })} · {formatDateTime(s.created_at, lang)}</p>
                <p className="text-muted-foreground">{s.reason} {s.actor && `— ${s.actor}`}</p>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><StickyNote className="size-4" /> {t('admin:merchants.notes')}</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            {canManage && (
              <div className="flex gap-2">
                <Textarea rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('admin:merchants.note_placeholder')} />
                <Button className="self-end" disabled={!note.trim()} loading={addNote.isPending} onClick={() => addNote.mutate()}>{t('admin:merchants.add_note')}</Button>
              </div>
            )}
            {d.notes.map((n, i) => (
              <div key={i} className="rounded-md border p-2">
                <p className="whitespace-pre-wrap">{n.body}</p>
                <p className="text-xs text-muted-foreground">{n.author ?? '—'} · {formatDateTime(n.created_at, lang)}</p>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>{t('admin:merchants.support')}</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {d.tickets.length === 0 && <p className="text-muted-foreground">—</p>}
            {d.tickets.map((tk) => (
              <Link key={tk.id} to={`/admin/support?ticket=${tk.id}`} className="flex justify-between gap-2 rounded-md border p-2 hover:bg-muted">
                <span>{tk.subject}</span>
                <span className="text-muted-foreground">{t(`billing:support.status.${tk.status}`)}</span>
              </Link>
            ))}
          </CardContent>
        </Card>
      </div>

      <ReasonDialog
        open={action === 'extend'}
        onOpenChange={(o) => !o && setAction(null)}
        title={t('admin:merchants.extend')}
        description={t('admin:merchants.extend_text')}
        confirmLabel={t('admin:merchants.extend')}
        loading={run.isPending}
        onConfirm={(reason) => run.mutate({ kind: 'extend', reason })}
      >
        <FormField label={t('admin:merchants.days')} htmlFor="days">
          <Input id="days" type="number" min={1} max={366} value={days} onChange={(e) => setDays(Math.max(1, Math.min(366, Number(e.target.value) || 1)))} />
        </FormField>
      </ReasonDialog>
      <ReasonDialog open={action === 'revoke'} onOpenChange={o => { if (!o) setAction(null) }} title={t('admin:merchants.revoke_sessions')} description={t('admin:merchants.revoke_text')} confirmLabel={t('admin:merchants.revoke_sessions')} destructive loading={run.isPending} onConfirm={reason => run.mutate({ kind: 'revoke', reason })} />
      <ReasonDialog
        open={action === 'plan'}
        onOpenChange={(o) => !o && setAction(null)}
        title={t('admin:merchants.change_plan')}
        description={t('admin:merchants.change_plan_text')}
        confirmLabel={t('admin:merchants.change_plan')}
        loading={run.isPending}
        onConfirm={(reason) => planId && run.mutate({ kind: 'plan', reason })}
      >
        <FormField label={t('billing:fields.plan')} htmlFor="new_plan">
          <NativeSelect id="new_plan" value={planId} onChange={(e) => setPlanId(e.target.value)}>
            <option value="">{t('common:select')}</option>
            {(plans.data ?? []).filter((p) => !p.is_trial).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </NativeSelect>
        </FormField>
      </ReasonDialog>
      <ReasonDialog
        open={action === 'suspend' || action === 'restore'}
        onOpenChange={(o) => !o && setAction(null)}
        title={action === 'suspend' ? t('admin:merchants.suspend') : t('admin:merchants.restore')}
        description={action === 'suspend' ? t('admin:merchants.suspend_text') : t('admin:merchants.restore_text')}
        confirmLabel={action === 'suspend' ? t('admin:merchants.suspend') : t('admin:merchants.restore')}
        destructive={action === 'suspend'}
        loading={run.isPending}
        onConfirm={(reason) => action && run.mutate({ kind: action, reason })}
      />
    </div>
  )
}
