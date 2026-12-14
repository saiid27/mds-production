import { requireSupabase } from '@/lib/supabase'
import type {
  Account, AuditLog, CostCenter, Currency, ExchangeRate, FiscalPeriod, FiscalYear, JournalEntry, JournalEntryInput,
  JournalEntryWithLines, JournalStatus, SaveJournalResult,
} from '@/types/domain'

const db = () => requireSupabase()

// ---------------------------------------------------------------- reference
export async function fetchCurrencies(): Promise<Currency[]> {
  const { data, error } = await db().from('currencies').select('*').eq('is_active', true).order('is_legacy').order('code')
  if (error) throw error
  return (data ?? []) as Currency[]
}

// ---------------------------------------------------------------- accounts
export async function fetchAccounts(orgId: string): Promise<Account[]> {
  const { data, error } = await db().from('accounts').select('*').eq('organization_id', orgId).order('code')
  if (error) throw error
  return (data ?? []) as Account[]
}

export interface AccountInput {
  id?: string
  code: string
  name: string
  account_type: Account['account_type']
  account_subtype: string
  parent_id: string | null
  description?: string | null
  is_postable: boolean
  currency_code?: string | null
  is_active?: boolean
}

export async function saveAccount(orgId: string, input: AccountInput) {
  const common = {
    code: input.code.trim(),
    name: input.name.trim(),
    account_subtype: input.account_subtype,
    parent_id: input.parent_id || null,
    description: input.description?.trim() || null,
    is_postable: input.is_postable,
    currency_code: input.currency_code || null,
    is_active: input.is_active ?? true,
  }
  const q = input.id
    ? db().from('accounts').update(common).eq('id', input.id).eq('organization_id', orgId)
    : db().from('accounts').insert({ ...common, organization_id: orgId, account_type: input.account_type })
  const { error } = await q
  if (error) throw error
}

export async function fetchCostCenters(orgId: string): Promise<CostCenter[]> {
  const { data, error } = await db().from('cost_centers').select('*').eq('organization_id', orgId).order('code')
  if (error) throw error
  return (data ?? []) as CostCenter[]
}

export async function saveCostCenter(orgId: string, input: { id?: string; code: string; name: string; is_active?: boolean }) {
  const payload = { code: input.code.trim(), name: input.name.trim(), is_active: input.is_active ?? true }
  // organization_id is immutable server-side: only sent on insert.
  const q = input.id
    ? db().from('cost_centers').update(payload).eq('id', input.id).eq('organization_id', orgId)
    : db().from('cost_centers').insert({ ...payload, organization_id: orgId })
  const { error } = await q
  if (error) throw error
}

// ---------------------------------------------------------------- journals
export interface JournalListParams {
  orgId: string
  status?: JournalStatus | 'all'
  from?: string
  to?: string
  search?: string
  page: number
  pageSize: number
}

export async function fetchJournalEntries(p: JournalListParams): Promise<{ rows: JournalEntry[]; count: number }> {
  let q = db()
    .from('journal_entries')
    .select('*', { count: 'exact' })
    .eq('organization_id', p.orgId)
    .order('entry_date', { ascending: false })
    .order('created_at', { ascending: false })
    .range(p.page * p.pageSize, p.page * p.pageSize + p.pageSize - 1)
  if (p.status && p.status !== 'all') q = q.eq('status', p.status)
  if (p.from) q = q.gte('entry_date', p.from)
  if (p.to) q = q.lte('entry_date', p.to)
  if (p.search) {
    // PostgREST `or` filter: escape characters that have syntactic meaning.
    const s = p.search.replace(/[,()*\\]/g, ' ').trim()
    if (s) q = q.or(`description.ilike.*${s}*,entry_number.ilike.*${s}*,reference.ilike.*${s}*`)
  }
  const { data, error, count } = await q
  if (error) throw error
  return { rows: (data ?? []) as JournalEntry[], count: count ?? 0 }
}

export async function fetchJournalEntry(id: string): Promise<JournalEntryWithLines | null> {
  const { data, error } = await db()
    .from('journal_entries')
    .select('*, journal_entry_lines(*)')
    .eq('id', id)
    .order('line_number', { referencedTable: 'journal_entry_lines' })
    .maybeSingle()
  if (error) throw error
  return data as JournalEntryWithLines | null
}

export async function saveJournalEntry(input: JournalEntryInput, idempotencyKey?: string): Promise<SaveJournalResult> {
  const { data, error } = await db().rpc('save_journal_entry', { p_entry: input, p_idempotency_key: idempotencyKey ?? null })
  if (error) throw error
  return data as SaveJournalResult
}

export async function journalAction(action: 'submit' | 'approve' | 'post' | 'delete', id: string) {
  const fn = { submit: 'submit_journal_entry', approve: 'approve_journal_entry', post: 'post_journal_entry', delete: 'delete_journal_draft' }[action]
  const { data, error } = await db().rpc(fn, { p_entry_id: id })
  if (error) throw error
  return data as { id: string; status: JournalStatus; entry_number?: string } | null
}

export async function rejectJournalEntry(id: string, reason: string) {
  const { error } = await db().rpc('reject_journal_entry', { p_entry_id: id, p_reason: reason })
  if (error) throw error
}

export async function reverseJournalEntry(id: string, date: string, reason: string, idempotencyKey: string) {
  const { data, error } = await db().rpc('reverse_journal_entry', {
    p_entry_id: id,
    p_reversal_date: date,
    p_reason: reason,
    p_idempotency_key: idempotencyKey,
  })
  if (error) throw error
  return data as { id: string; entry_number: string }
}

export async function duplicateJournalEntry(id: string, date?: string): Promise<string> {
  const { data, error } = await db().rpc('duplicate_journal_entry', { p_entry_id: id, p_entry_date: date ?? null })
  if (error) throw error
  return data as string
}

// ---------------------------------------------------------------- periods
export async function fetchFiscalYears(orgId: string): Promise<(FiscalYear & { fiscal_periods: FiscalPeriod[] })[]> {
  const { data, error } = await db()
    .from('fiscal_years')
    .select('*, fiscal_periods(*)')
    .eq('organization_id', orgId)
    .order('start_date', { ascending: false })
    .order('period_number', { referencedTable: 'fiscal_periods' })
  if (error) throw error
  return (data ?? []) as (FiscalYear & { fiscal_periods: FiscalPeriod[] })[]
}

export async function createFiscalYear(orgId: string, start: string, end?: string, name?: string) {
  const { error } = await db().rpc('create_fiscal_year', { p_org: orgId, p_start: start, p_end: end ?? null, p_name: name ?? null })
  if (error) throw error
}

export async function setPeriodStatus(periodId: string, status: 'open' | 'closed') {
  const { error } = await db().rpc('set_fiscal_period_status', { p_period_id: periodId, p_status: status })
  if (error) throw error
}

export async function closeFiscalYear(yearId: string) {
  const { data, error } = await db().rpc('close_fiscal_year', { p_year_id: yearId, p_retained_earnings_account: null })
  if (error) throw error
  return data as { closing_entry_id: string | null; net_result: string }
}

export async function reopenFiscalYear(yearId: string, reason: string) {
  const { error } = await db().rpc('reopen_fiscal_year', { p_year_id: yearId, p_reason: reason })
  if (error) throw error
}

export async function updateAccountingSettings(orgId: string, patch: Record<string, unknown>) {
  const { error } = await db().rpc('update_accounting_settings', { p_org: orgId, p: patch })
  if (error) throw error
}

// ---------------------------------------------------------------- rates
export async function fetchExchangeRates(orgId: string): Promise<ExchangeRate[]> {
  const { data, error } = await db().from('exchange_rates').select('*').eq('organization_id', orgId).order('rate_date', { ascending: false }).limit(500)
  if (error) throw error
  return (data ?? []) as ExchangeRate[]
}

export async function saveExchangeRate(orgId: string, input: { currency_code: string; rate_date: string; rate: string }) {
  const { error } = await db().rpc('save_exchange_rate', {
    p_org: orgId,
    p_currency: input.currency_code,
    p_rate_date: input.rate_date,
    p_rate: input.rate,
  })
  if (error) throw error
}

// ---------------------------------------------------------------- audit
export async function fetchAuditLogs(orgId: string, page: number, pageSize: number, action?: string) {
  let q = db()
    .from('audit_logs')
    .select('*', { count: 'exact' })
    .eq('organization_id', orgId)
    .order('created_at', { ascending: false })
    .range(page * pageSize, page * pageSize + pageSize - 1)
  if (action) q = q.ilike('action', `${action.replace(/[%_]/g, '')}%`)
  const { data, error, count } = await q
  if (error) throw error
  return { rows: (data ?? []) as AuditLog[], count: count ?? 0 }
}
