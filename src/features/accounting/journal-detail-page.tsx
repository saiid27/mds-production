import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Check, Copy, Pencil, Printer, RotateCcw, Send, ShieldCheck, Trash2, Undo2, X } from 'lucide-react'
import { PageHeader } from '@/components/layout/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/ui/dialog'
import { Input, Textarea } from '@/components/ui/input'
import { Alert, ErrorState } from '@/components/ui/states'
import { Spinner } from '@/components/ui/misc'
import { AmountCell, Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { FormField } from '@/components/forms/form-field'
import { useWorkspace } from '@/features/organizations/workspace-context'
import { useOrganizationSettings } from '@/features/organizations/use-workspace'
import {
  duplicateJournalEntry, fetchJournalEntry, journalAction, rejectJournalEntry, reverseJournalEntry,
} from '@/services/accounting'
import { formatAmount, formatDate, formatDateTime, formatMoney, isoDate } from '@/lib/format'
import { accountName } from '@/lib/accounts'
import { errorMessage } from '@/lib/errors'
import { newIdempotencyKey } from '@/lib/utils'
import { accountingKeys, useAccounts, useMemberNames } from './hooks'
import { JournalStatusBadge } from './status-badge'

type Action = 'submit' | 'approve' | 'post' | 'delete' | 'reject' | 'reverse' | null

export function JournalDetailPage() {
  const { id = '' } = useParams()
  const { t, i18n } = useTranslation()
  const lang = i18n.resolvedLanguage ?? 'fr'
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { organization, can } = useWorkspace()
  const settings = useOrganizationSettings(organization.id)
  const accounts = useAccounts(organization.id)
  const names = useMemberNames(organization.id)
  const [action, setAction] = useState<Action>(null)
  const [reason, setReason] = useState('')
  const [reversalDate, setReversalDate] = useState(isoDate(new Date()))
  const [reverseKey] = useState(() => newIdempotencyKey('rev'))

  const entry = useQuery({ queryKey: accountingKeys.journal(organization.id, id), queryFn: () => fetchJournalEntry(id) })
  const accountById = useMemo(() => new Map((accounts.data ?? []).map((a) => [a.id, a])), [accounts.data])

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: accountingKeys.journals(organization.id) })
    await queryClient.invalidateQueries({ queryKey: ['dashboard', organization.id] })
  }

  const mutation = useMutation({
    mutationFn: async (a: Exclude<Action, null>) => {
      switch (a) {
        case 'reject':
          return rejectJournalEntry(id, reason)
        case 'reverse':
          return reverseJournalEntry(id, reversalDate, reason, reverseKey)
        default:
          return journalAction(a, id)
      }
    },
    onSuccess: async (result, a) => {
      toast.success(t(`accounting:detail.done_${a}`))
      setAction(null)
      setReason('')
      await refresh()
      if (a === 'delete') navigate('/app/accounting/journals', { replace: true })
      if (a === 'reverse' && result && typeof result === 'object' && 'id' in result) navigate(`/app/accounting/journals/${result.id}`)
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  })

  const duplicate = useMutation({
    mutationFn: () => duplicateJournalEntry(id),
    onSuccess: async (newId) => {
      await refresh()
      navigate(`/app/accounting/journals/${newId}/edit`)
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  })

  if (entry.isLoading) return <Spinner label={t('common:loading')} />
  if (entry.error || !entry.data) return <ErrorState title={t('common:error_title')} message={entry.error ? errorMessage(entry.error, t) : t('errors:journal_not_found')} />
  const e = entry.data
  const cur = e.currency_code
  const base = organization.base_currency
  const requireApproval = settings.data?.require_journal_approval
  const editableTypes = ['manual', 'opening', 'adjustment', 'accrual']
  const person = (uid: string | null) => (uid ? names.get(uid) ?? '—' : '—')

  return (
    <div className="print-area">
      <PageHeader
        title={e.entry_number ?? t('accounting:journals.unnumbered')}
        description={e.description}
        actions={
          <>
            {e.status === 'draft' && can('accounting.journal.create') && (
              <>
                <Button variant="outline" asChild><Link to={`/app/accounting/journals/${id}/edit`}><Pencil /> {t('common:edit')}</Link></Button>
                <Button variant="ghost" onClick={() => setAction('delete')}><Trash2 /> {t('common:delete')}</Button>
                {requireApproval && <Button onClick={() => setAction('submit')}><Send /> {t('accounting:detail.submit')}</Button>}
              </>
            )}
            {['pending_approval', 'approved'].includes(e.status) && can('accounting.journal.approve') && (
              <Button variant="outline" onClick={() => setAction('reject')}><X /> {t('accounting:detail.reject')}</Button>
            )}
            {e.status === 'pending_approval' && can('accounting.journal.approve') && (
              <Button onClick={() => setAction('approve')}><ShieldCheck /> {t('accounting:detail.approve')}</Button>
            )}
            {((e.status === 'approved') || (e.status === 'draft' && !requireApproval)) && can('accounting.journal.post') && (
              <Button variant="secondary" onClick={() => setAction('post')}><Check /> {t('accounting:detail.post')}</Button>
            )}
            {e.status === 'posted' && !e.reversed_by_id && e.entry_type !== 'closing' && can('accounting.journal.reverse') && (
              <Button variant="outline" onClick={() => setAction('reverse')}><Undo2 /> {t('accounting:detail.reverse')}</Button>
            )}
            {editableTypes.includes(e.entry_type) && can('accounting.journal.create') && (
              <Button variant="ghost" onClick={() => duplicate.mutate()} loading={duplicate.isPending}><Copy /> {t('accounting:detail.duplicate')}</Button>
            )}
            <Button variant="ghost" size="icon" onClick={() => window.print()} aria-label={t('common:print')}><Printer /></Button>
          </>
        }
      />

      {e.rejection_reason && e.status === 'draft' && <Alert variant="warning" className="mb-4" title={t('accounting:detail.rejected')}>{e.rejection_reason}</Alert>}
      {e.reversed_by_id && (
        <Alert variant="info" className="mb-4">
          <Link className="underline" to={`/app/accounting/journals/${e.reversed_by_id}`}>{t('accounting:detail.reversed_by')}</Link>
        </Alert>
      )}
      {e.reversal_of_id && (
        <Alert variant="info" className="mb-4">
          <Link className="underline" to={`/app/accounting/journals/${e.reversal_of_id}`}><RotateCcw className="me-1 inline size-3" />{t('accounting:detail.reversal_of')}</Link>
        </Alert>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>{t('accounting:fields.account')}</TableHead>
                  <TableHead className="hidden sm:table-cell">{t('accounting:fields.line_description')}</TableHead>
                  <TableHead className="text-end">{t('accounting:fields.debit')}</TableHead>
                  <TableHead className="text-end">{t('accounting:fields.credit')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {e.journal_entry_lines.map((l) => {
                  const a = accountById.get(l.account_id)
                  return (
                    <TableRow key={l.id}>
                      <TableCell>
                        <span className="font-mono text-xs" dir="ltr">{a?.code}</span> {accountName(a, lang)}
                      </TableCell>
                      <TableCell className="hidden text-muted-foreground sm:table-cell">{l.description}</TableCell>
                      <AmountCell dir="ltr">{Number(l.debit) !== 0 ? formatAmount(l.debit, cur, lang) : ''}</AmountCell>
                      <AmountCell dir="ltr">{Number(l.credit) !== 0 ? formatAmount(l.credit, cur, lang) : ''}</AmountCell>
                    </TableRow>
                  )
                })}
              </TableBody>
              <TableFooter>
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={2} className="hidden sm:table-cell">{t('common:total')}</TableCell>
                  <TableCell className="sm:hidden">{t('common:total')}</TableCell>
                  <AmountCell dir="ltr">{formatAmount(e.total_debit, cur, lang)}</AmountCell>
                  <AmountCell dir="ltr">{formatAmount(e.total_credit, cur, lang)}</AmountCell>
                </TableRow>
              </TableFooter>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>{t('accounting:detail.information')}</CardTitle></CardHeader>
          <CardContent>
            <dl className="space-y-2 text-sm">
              {[
                [t('accounting:fields.status'), <JournalStatusBadge key="s" status={e.status} reversed={Boolean(e.reversed_by_id)} />],
                [t('accounting:fields.date'), formatDate(e.entry_date, lang)],
                [t('accounting:fields.entry_type'), t(`accounting:entry_types.${e.entry_type}`)],
                [t('accounting:fields.reference'), e.reference || '—'],
                [t('accounting:fields.currency'), cur],
                ...(cur !== base
                  ? [
                      [t('accounting:fields.exchange_rate'), <span key="r" dir="ltr">{String(e.exchange_rate)}</span>],
                      [t('accounting:detail.base_amount'), <span key="b" dir="ltr">{formatMoney(e.base_total_debit, base, lang)}</span>],
                    ]
                  : []),
                [t('accounting:detail.created_by'), `${person(e.created_by)} · ${formatDateTime(e.created_at, lang)}`],
                ...(e.approved_by ? [[t('accounting:detail.approved_by'), person(e.approved_by)]] : []),
                ...(e.posted_at ? [[t('accounting:detail.posted_by'), `${person(e.posted_by)} · ${formatDateTime(e.posted_at, lang)}`]] : []),
              ].map(([k, v], i) => (
                <div key={i} className="flex justify-between gap-3 border-b pb-2 last:border-0">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className="text-end font-medium">{v}</dd>
                </div>
              ))}
            </dl>
            {e.status === 'posted' && <p className="mt-3 flex gap-2 text-xs text-muted-foreground"><ShieldCheck className="size-4 shrink-0 text-success" />{t('accounting:detail.immutable_note')}</p>}
          </CardContent>
        </Card>
      </div>

      {(['submit', 'approve', 'post', 'delete'] as const).map((a) => (
        <ConfirmDialog
          key={a}
          open={action === a}
          onOpenChange={(o) => !o && setAction(null)}
          title={t(`accounting:detail.confirm_${a}_title`)}
          description={t(`accounting:detail.confirm_${a}_text`)}
          confirmLabel={t(`accounting:detail.${a === 'delete' ? 'delete' : a}`)}
          cancelLabel={t('common:cancel')}
          destructive={a === 'delete'}
          loading={mutation.isPending}
          onConfirm={() => mutation.mutate(a)}
        />
      ))}
      <ConfirmDialog
        open={action === 'reject'}
        onOpenChange={(o) => !o && setAction(null)}
        title={t('accounting:detail.confirm_reject_title')}
        confirmLabel={t('accounting:detail.reject')}
        cancelLabel={t('common:cancel')}
        loading={mutation.isPending}
        onConfirm={() => reason.trim() && mutation.mutate('reject')}
      >
        <FormField label={t('accounting:detail.reason')} htmlFor="reject_reason" required>
          <Textarea value={reason} onChange={(ev) => setReason(ev.target.value)} maxLength={500} />
        </FormField>
      </ConfirmDialog>
      <ConfirmDialog
        open={action === 'reverse'}
        onOpenChange={(o) => !o && setAction(null)}
        title={t('accounting:detail.confirm_reverse_title')}
        description={t('accounting:detail.confirm_reverse_text')}
        confirmLabel={t('accounting:detail.reverse')}
        cancelLabel={t('common:cancel')}
        destructive
        loading={mutation.isPending}
        onConfirm={() => reason.trim() && mutation.mutate('reverse')}
      >
        <div className="grid gap-3">
          <FormField label={t('accounting:detail.reversal_date')} htmlFor="reversal_date" required>
            <Input type="date" value={reversalDate} min={e.entry_date} onChange={(ev) => setReversalDate(ev.target.value)} />
          </FormField>
          <FormField label={t('accounting:detail.reason')} htmlFor="reverse_reason" required>
            <Textarea value={reason} onChange={(ev) => setReason(ev.target.value)} maxLength={300} />
          </FormField>
        </div>
      </ConfirmDialog>
    </div>
  )
}
