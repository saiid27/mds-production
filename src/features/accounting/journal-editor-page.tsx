import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { AlertTriangle, CheckCircle2, CloudOff, Plus, Save, Send, Trash2 } from 'lucide-react'
import { PageHeader } from '@/components/layout/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input, NativeSelect } from '@/components/ui/input'
import { Alert, ErrorState } from '@/components/ui/states'
import { Spinner } from '@/components/ui/misc'
import { FormField } from '@/components/forms/form-field'
import { MoneyInput } from '@/components/forms/money-input'
import { useAuth } from '@/features/auth/auth-context'
import { useWorkspace } from '@/features/organizations/workspace-context'
import { useBranches, useOrganizationSettings } from '@/features/organizations/use-workspace'
import { fetchJournalEntry, journalAction, saveJournalEntry } from '@/services/accounting'
import { deleteDraft, loadDraft, saveDraft } from '@/lib/offline-drafts'
import { hasValidPrecision, journalTotals, parseAmount, toBase, toWire } from '@/lib/money'
import { formatAmount, formatMoney, isoDate } from '@/lib/format'
import { accountName } from '@/lib/accounts'
import { errorMessage } from '@/lib/errors'
import { newIdempotencyKey, cn } from '@/lib/utils'
import { useOnline } from '@/hooks/use-online'
import { RequirePermission } from '@/features/common/guards'
import type { AccountType, JournalEntryInput } from '@/types/domain'
import { accountingKeys, useAccounts, useCostCenters, useCurrencies } from './hooks'

interface LineState {
  key: string
  account_id: string
  description: string
  debit: string
  credit: string
  cost_center_id: string
}
interface HeaderState {
  entry_date: string
  description: string
  reference: string
  entry_type: JournalEntryInput['entry_type']
  currency_code: string
  exchange_rate: string
  branch_id: string
}
interface EditorState {
  header: HeaderState
  lines: LineState[]
}

const emptyLine = (): LineState => ({ key: crypto.randomUUID(), account_id: '', description: '', debit: '', credit: '', cost_center_id: '' })
const TYPE_ORDER: AccountType[] = ['asset', 'liability', 'equity', 'revenue', 'expense']

function JournalEditor() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const { t, i18n } = useTranslation()
  const lang = i18n.resolvedLanguage ?? 'fr'
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const online = useOnline()
  const { user } = useAuth()
  const { organization, can, branchId } = useWorkspace()
  const settings = useOrganizationSettings(organization.id)
  const accounts = useAccounts(organization.id)
  const costCenters = useCostCenters(organization.id)
  const currencies = useCurrencies()
  const branches = useBranches(organization.id)
  const base = organization.base_currency
  const draftId = id ?? 'new'

  const existing = useQuery({
    queryKey: accountingKeys.journal(organization.id, id ?? ''),
    queryFn: () => fetchJournalEntry(id!),
    enabled: Boolean(id),
  })

  const initialType = (params.get('type') as HeaderState['entry_type'] | null) ?? 'manual'
  const [state, setState] = useState<EditorState>(() => ({
    header: {
      entry_date: isoDate(new Date()), description: '', reference: '',
      entry_type: ['manual', 'opening', 'adjustment', 'accrual'].includes(initialType) ? initialType : 'manual',
      currency_code: base, exchange_rate: '', branch_id: branchId ?? '',
    },
    lines: [emptyLine(), emptyLine()],
  }))
  const [loadedFromServer, setLoadedFromServer] = useState(false)
  const [localDraft, setLocalDraft] = useState<{ data: EditorState; updatedAt: string } | null>(null)
  const [attempted, setAttempted] = useState(false)
  const idem = useRef<{ payload: string; key: string } | null>(null)

  // Hydrate once from the server copy (editing an existing draft) — adjusted during render, not in an effect.
  const serverCopy = existing.data
  if (serverCopy && !loadedFromServer) {
    const e = serverCopy
    setState({
      header: {
        entry_date: e.entry_date, description: e.description, reference: e.reference ?? '',
        entry_type: (['manual', 'opening', 'adjustment', 'accrual'].includes(e.entry_type) ? e.entry_type : 'manual') as HeaderState['entry_type'],
        currency_code: e.currency_code, exchange_rate: e.currency_code === base ? '' : String(e.exchange_rate), branch_id: e.branch_id ?? '',
      },
      lines: e.journal_entry_lines.map((l) => ({
        key: l.id, account_id: l.account_id, description: l.description ?? '',
        debit: parseAmount(l.debit)?.isZero() ? '' : String(l.debit), credit: parseAmount(l.credit)?.isZero() ? '' : String(l.credit),
        cost_center_id: l.cost_center_id ?? '',
      })),
    })
    setLoadedFromServer(true)
  }

  // Offer to restore an unsaved local draft.
  useEffect(() => {
    if (!user) return
    void loadDraft<EditorState>(user.id, organization.id, 'journal', draftId).then((d) => {
      if (d) setLocalDraft({ data: d.data, updatedAt: d.updatedAt })
    })
  }, [user, organization.id, draftId])

  // Autosave locally (debounced). Never authoritative.
  useEffect(() => {
    if (!user) return
    const hasContent = state.header.description || state.lines.some((l) => l.account_id || l.debit || l.credit)
    if (!hasContent) return
    const handle = setTimeout(() => void saveDraft(user.id, organization.id, 'journal', draftId, state), 800)
    return () => clearTimeout(handle)
  }, [state, user, organization.id, draftId])

  const totals = useMemo(() => journalTotals(state.lines), [state.lines])
  const isForeign = state.header.currency_code !== base && !(['MRU', 'MRO'].includes(state.header.currency_code) && ['MRU', 'MRO'].includes(base))
  const fixedRate = state.header.currency_code !== base && !isForeign ? (base === 'MRU' ? '0.1' : '10') : null
  const rate = fixedRate ?? (isForeign ? state.header.exchange_rate : '1')
  const postable = useMemo(() => (accounts.data ?? []).filter((a) => a.is_postable), [accounts.data])
  const accountById = useMemo(() => new Map((accounts.data ?? []).map((a) => [a.id, a])), [accounts.data])

  const issues = useMemo(() => {
    const list: string[] = []
    if (!state.header.description.trim()) list.push(t('accounting:editor.issue_description'))
    const used = state.lines.filter((l) => l.account_id || l.debit || l.credit)
    if (used.length < 2) list.push(t('accounting:editor.issue_two_lines'))
    used.forEach((l, i) => {
      const d = parseAmount(l.debit), c = parseAmount(l.credit)
      if (!l.account_id) list.push(t('accounting:editor.issue_account', { line: i + 1 }))
      if ((l.debit && !d) || (l.credit && !c)) list.push(t('accounting:editor.issue_amount', { line: i + 1 }))
      if (d && c && !d.isZero() && !c.isZero()) list.push(t('accounting:editor.issue_both', { line: i + 1 }))
      if ((!d || d.isZero()) && (!c || c.isZero())) list.push(t('accounting:editor.issue_zero_amount', { line: i + 1 }))
      if ((l.debit && !hasValidPrecision(l.debit, state.header.currency_code)) || (l.credit && !hasValidPrecision(l.credit, state.header.currency_code)))
        list.push(t('accounting:editor.issue_precision', { line: i + 1 }))
      const acc = accountById.get(l.account_id)
      if (acc?.is_control) list.push(t('accounting:editor.issue_control', { line: i + 1, account: acc.code }))
    })
    if (isForeign && state.header.exchange_rate && !parseAmount(state.header.exchange_rate)?.greaterThan(0)) list.push(t('accounting:editor.issue_rate'))
    return list
  }, [state, t, accountById, isForeign])

  const buildPayload = (): JournalEntryInput => ({
    id,
    organization_id: organization.id,
    entry_date: state.header.entry_date,
    description: state.header.description.trim(),
    reference: state.header.reference.trim() || undefined,
    entry_type: state.header.entry_type,
    currency_code: state.header.currency_code,
    exchange_rate: isForeign && state.header.exchange_rate ? toWire(state.header.exchange_rate) : undefined,
    branch_id: state.header.branch_id || null,
    lines: state.lines
      .filter((l) => l.account_id || l.debit || l.credit)
      .map((l) => ({
        account_id: l.account_id,
        description: l.description.trim() || undefined,
        debit: l.debit ? toWire(l.debit) : '0',
        credit: l.credit ? toWire(l.credit) : '0',
        cost_center_id: l.cost_center_id || null,
      })),
  })

  const save = useMutation({
    mutationFn: async (mode: 'draft' | 'post' | 'submit') => {
      const payload = buildPayload()
      const json = JSON.stringify(payload)
      // Same intent + same payload → same key (safe retry); changed payload → new key.
      if (!idem.current || idem.current.payload !== json) idem.current = { payload: json, key: newIdempotencyKey('je') }
      const result = await saveJournalEntry(payload, idem.current.key)
      if (mode === 'post') await journalAction('post', result.id)
      if (mode === 'submit') await journalAction('submit', result.id)
      return { result, mode }
    },
    onSuccess: async ({ result, mode }) => {
      if (user) await deleteDraft(user.id, organization.id, 'journal', draftId)
      await queryClient.invalidateQueries({ queryKey: accountingKeys.journals(organization.id) })
      await queryClient.invalidateQueries({ queryKey: ['dashboard', organization.id] })
      toast.success(t(`accounting:editor.success_${mode}`))
      navigate(`/app/accounting/journals/${result.id}`, { replace: true })
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  })

  const setHeader = (patch: Partial<HeaderState>) => setState((s) => ({ ...s, header: { ...s.header, ...patch } }))
  const setLine = (key: string, patch: Partial<LineState>) =>
    setState((s) => ({ ...s, lines: s.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }))
  const balanceLine = (key: string) => {
    const others = journalTotals(state.lines.filter((l) => l.key !== key))
    const diff = others.debit.minus(others.credit)
    setLine(key, diff.isNegative() ? { debit: diff.abs().toFixed(), credit: '' } : { credit: diff.toFixed(), debit: '' })
  }

  if (id && existing.isLoading) return <Spinner label={t('common:loading')} />
  if (existing.error) return <ErrorState title={t('common:error_title')} message={errorMessage(existing.error, t)} />
  if (id && existing.data && existing.data.status !== 'draft') {
    return <Alert variant="warning" title={t('accounting:editor.not_editable_title')}>{t('accounting:editor.not_editable_text')}</Alert>
  }

  const requireApproval = settings.data?.require_journal_approval
  const submitAttempt = (mode: 'draft' | 'post' | 'submit') => {
    setAttempted(true)
    if (mode !== 'draft' && (issues.length > 0 || !totals.balanced)) return
    if (mode === 'draft' && !state.header.description.trim()) return
    save.mutate(mode)
  }

  return (
    <div>
      <PageHeader
        title={id ? t('accounting:editor.edit_title') : t('accounting:editor.new_title')}
        description={t('accounting:editor.subtitle')}
        actions={
          <>
            <Button variant="outline" onClick={() => submitAttempt('draft')} loading={save.isPending && save.variables === 'draft'} disabled={!online}>
              <Save /> {t('accounting:editor.save_draft')}
            </Button>
            {requireApproval ? (
              <Button onClick={() => submitAttempt('submit')} loading={save.isPending && save.variables === 'submit'} disabled={!online}>
                <Send /> {t('accounting:editor.save_submit')}
              </Button>
            ) : (
              can('accounting.journal.post') && (
                <Button variant="secondary" onClick={() => submitAttempt('post')} loading={save.isPending && save.variables === 'post'} disabled={!online}>
                  <CheckCircle2 /> {t('accounting:editor.save_post')}
                </Button>
              )
            )}
          </>
        }
      />

      {!online && <Alert variant="warning" className="mb-4" title={t('accounting:editor.offline_title')}>{t('accounting:editor.offline_text')}</Alert>}
      {localDraft && (
        <Alert variant="info" className="mb-4" title={t('accounting:editor.local_draft_title')}>
          <div className="flex flex-wrap items-center gap-2">
            <span>{t('accounting:editor.local_draft_text')}</span>
            <Button size="sm" variant="outline" onClick={() => { setState(localDraft.data); setLocalDraft(null) }}>{t('accounting:editor.restore')}</Button>
            <Button size="sm" variant="ghost" onClick={() => { if (user) void deleteDraft(user.id, organization.id, 'journal', draftId); setLocalDraft(null) }}>{t('accounting:editor.discard')}</Button>
          </div>
        </Alert>
      )}
      {existing.data?.rejection_reason && (
        <Alert variant="warning" className="mb-4" title={t('accounting:detail.rejected')}>{existing.data.rejection_reason}</Alert>
      )}

      <Card className="mb-4">
        <CardContent className="grid gap-4 pt-4 sm:grid-cols-2 sm:pt-5 lg:grid-cols-4">
          <FormField label={t('accounting:fields.date')} htmlFor="entry_date" required>
            <Input type="date" value={state.header.entry_date} onChange={(e) => setHeader({ entry_date: e.target.value })} />
          </FormField>
          <FormField label={t('accounting:fields.entry_type')} htmlFor="entry_type">
            <NativeSelect value={state.header.entry_type} onChange={(e) => setHeader({ entry_type: e.target.value as HeaderState['entry_type'] })}>
              {(['manual', 'opening', 'adjustment', 'accrual'] as const).map((x) => <option key={x} value={x}>{t(`accounting:entry_types.${x}`)}</option>)}
            </NativeSelect>
          </FormField>
          <FormField label={t('accounting:fields.currency')} htmlFor="currency_code">
            <NativeSelect value={state.header.currency_code} onChange={(e) => setHeader({ currency_code: e.target.value, exchange_rate: '' })}>
              {(currencies.data ?? [{ code: base }]).map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
            </NativeSelect>
          </FormField>
          {state.header.currency_code !== base ? (
            <FormField
              label={t('accounting:fields.exchange_rate')}
              htmlFor="exchange_rate"
              hint={fixedRate ? t('accounting:editor.fixed_rate', { rate: fixedRate }) : t('accounting:editor.rate_hint', { base })}
            >
              <Input inputMode="decimal" dir="ltr" disabled={Boolean(fixedRate)} value={fixedRate ?? state.header.exchange_rate} onChange={(e) => setHeader({ exchange_rate: e.target.value })} />
            </FormField>
          ) : (branches.data?.length ?? 0) > 1 ? (
            <FormField label={t('accounting:fields.branch')} htmlFor="branch_id">
              <NativeSelect value={state.header.branch_id} onChange={(e) => setHeader({ branch_id: e.target.value })}>
                <option value="">{t('app:topbar.all_branches')}</option>
                {branches.data?.filter((b) => b.is_active).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </NativeSelect>
            </FormField>
          ) : <div className="hidden lg:block" />}
          <FormField label={t('accounting:fields.description')} htmlFor="description" required className="sm:col-span-2 lg:col-span-3"
            error={attempted && !state.header.description.trim() ? t('common:validation.required') : undefined}>
            <Input value={state.header.description} maxLength={500} onChange={(e) => setHeader({ description: e.target.value })} />
          </FormField>
          <FormField label={t('accounting:fields.reference')} htmlFor="reference">
            <Input value={state.header.reference} maxLength={100} onChange={(e) => setHeader({ reference: e.target.value })} />
          </FormField>
        </CardContent>
      </Card>

      <Card>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b bg-muted/50 text-xs uppercase text-muted-foreground">
              <tr>
                <th className="w-8 px-2 py-2 text-start">#</th>
                <th className="px-2 py-2 text-start">{t('accounting:fields.account')}</th>
                <th className="px-2 py-2 text-start">{t('accounting:fields.line_description')}</th>
                {(costCenters.data?.length ?? 0) > 0 && <th className="w-36 px-2 py-2 text-start">{t('accounting:fields.cost_center')}</th>}
                <th className="w-36 px-2 py-2 text-end">{t('accounting:fields.debit')}</th>
                <th className="w-36 px-2 py-2 text-end">{t('accounting:fields.credit')}</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {state.lines.map((l, i) => {
                const acc = accountById.get(l.account_id)
                return (
                  <tr key={l.key} className="border-b last:border-0">
                    <td className="px-2 py-1.5 text-xs text-muted-foreground">{i + 1}</td>
                    <td className="px-2 py-1.5">
                      <NativeSelect value={l.account_id} onChange={(e) => setLine(l.key, { account_id: e.target.value })} aria-label={t('accounting:fields.account')}
                        className={cn(attempted && !l.account_id && (l.debit || l.credit) && 'border-destructive')}>
                        <option value="">{t('accounting:editor.choose_account')}</option>
                        {TYPE_ORDER.map((type) => (
                          <optgroup key={type} label={t(`accounting:types.${type}`)}>
                            {postable.filter((a) => a.account_type === type && (a.is_active || a.id === l.account_id)).map((a) => (
                              <option key={a.id} value={a.id} disabled={a.is_control}>{a.code} · {accountName(a, lang)}{a.is_control ? ` (${t('accounting:accounts.control')})` : ''}</option>
                            ))}
                          </optgroup>
                        ))}
                      </NativeSelect>
                      {acc?.is_control && <p className="mt-1 text-xs text-destructive">{t('accounting:editor.control_hint')}</p>}
                    </td>
                    <td className="px-2 py-1.5">
                      <Input value={l.description} maxLength={300} onChange={(e) => setLine(l.key, { description: e.target.value })} aria-label={t('accounting:fields.line_description')} />
                    </td>
                    {(costCenters.data?.length ?? 0) > 0 && (
                      <td className="px-2 py-1.5">
                        <NativeSelect value={l.cost_center_id} onChange={(e) => setLine(l.key, { cost_center_id: e.target.value })} aria-label={t('accounting:fields.cost_center')}>
                          <option value="">—</option>
                          {costCenters.data?.filter((c) => c.is_active).map((c) => <option key={c.id} value={c.id}>{c.code}</option>)}
                        </NativeSelect>
                      </td>
                    )}
                    <td className="px-2 py-1.5">
                      <MoneyInput currency={state.header.currency_code} value={l.debit} onValueChange={(v) => setLine(l.key, { debit: v, credit: v ? '' : l.credit })}
                        aria-label={t('accounting:fields.debit')} onDoubleClick={() => balanceLine(l.key)} />
                    </td>
                    <td className="px-2 py-1.5">
                      <MoneyInput currency={state.header.currency_code} value={l.credit} onValueChange={(v) => setLine(l.key, { credit: v, debit: v ? '' : l.debit })}
                        aria-label={t('accounting:fields.credit')} onDoubleClick={() => balanceLine(l.key)} />
                    </td>
                    <td className="px-1 py-1.5">
                      <Button variant="ghost" size="icon-sm" disabled={state.lines.length <= 2} aria-label={t('accounting:editor.remove_line')}
                        onClick={() => setState((s) => ({ ...s, lines: s.lines.filter((x) => x.key !== l.key) }))}>
                        <Trash2 />
                      </Button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot className="border-t bg-muted/40 font-semibold">
              <tr>
                <td colSpan={(costCenters.data?.length ?? 0) > 0 ? 4 : 3} className="px-2 py-2">
                  <Button variant="ghost" size="sm" onClick={() => setState((s) => ({ ...s, lines: [...s.lines, emptyLine()] }))}>
                    <Plus /> {t('accounting:editor.add_line')}
                  </Button>
                </td>
                <td className="px-3 py-2 text-end tabular" dir="ltr">{formatAmount(totals.debit, state.header.currency_code, lang)}</td>
                <td className="px-3 py-2 text-end tabular" dir="ltr">{formatAmount(totals.credit, state.header.currency_code, lang)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
        <div className="flex flex-col gap-2 border-t p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className={cn('flex items-center gap-2 text-sm font-medium', totals.balanced ? 'text-success' : 'text-destructive')} role="status">
            {totals.balanced ? <CheckCircle2 className="size-4" /> : <AlertTriangle className="size-4" />}
            {totals.balanced
              ? t('accounting:editor.balanced')
              : t('accounting:editor.difference', { amount: formatMoney(totals.difference.abs(), state.header.currency_code, lang) })}
          </div>
          {state.header.currency_code !== base && rate && parseAmount(rate) && (
            <p className="text-xs text-muted-foreground">
              {t('accounting:editor.base_preview', { amount: formatMoney(toBase(totals.debit, rate, base), base, lang) })}
            </p>
          )}
          <p className="text-xs text-muted-foreground"><CloudOff className="me-1 inline size-3" />{t('accounting:editor.autosave_note')}</p>
        </div>
      </Card>

      {attempted && issues.length > 0 && (
        <Alert variant="error" className="mt-4" title={t('accounting:editor.issues_title')}>
          <ul className="list-disc ps-4">{issues.map((i) => <li key={i}>{i}</li>)}</ul>
        </Alert>
      )}
      <p className="mt-3 text-xs text-muted-foreground">{t('accounting:editor.server_note')}</p>
    </div>
  )
}

export function JournalEditorPage() {
  return (
    <RequirePermission permission="accounting.journal.create">
      <JournalEditor />
    </RequirePermission>
  )
}
