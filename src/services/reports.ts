import { requireSupabase } from '@/lib/supabase'
import type { DashboardSummary, GeneralLedger, StatementRow, TrialBalanceRow } from '@/types/domain'

const db = () => requireSupabase()

export interface ReportRange {
  orgId: string
  from: string
  to: string
  branchId?: string | null
}

export async function fetchTrialBalance(r: ReportRange & { excludeClosing?: boolean }): Promise<TrialBalanceRow[]> {
  const { data, error } = await db().rpc('report_trial_balance', {
    p_org: r.orgId, p_from: r.from, p_to: r.to, p_branch: r.branchId ?? null, p_exclude_closing: r.excludeClosing ?? false,
  })
  if (error) throw error
  return (data ?? []) as TrialBalanceRow[]
}

export async function fetchIncomeStatement(r: ReportRange & { costCenterId?: string | null }): Promise<StatementRow[]> {
  const { data, error } = await db().rpc('report_income_statement', {
    p_org: r.orgId, p_from: r.from, p_to: r.to, p_branch: r.branchId ?? null, p_cost_center: r.costCenterId ?? null,
  })
  if (error) throw error
  return (data ?? []) as StatementRow[]
}

export async function fetchBalanceSheet(orgId: string, asOf: string, branchId?: string | null): Promise<StatementRow[]> {
  const { data, error } = await db().rpc('report_balance_sheet', { p_org: orgId, p_as_of: asOf, p_branch: branchId ?? null })
  if (error) throw error
  return (data ?? []) as StatementRow[]
}

export async function fetchGeneralLedger(r: ReportRange & { accountId: string; limit: number; offset: number }): Promise<GeneralLedger> {
  const { data, error } = await db().rpc('report_general_ledger', {
    p_org: r.orgId, p_account: r.accountId, p_from: r.from, p_to: r.to, p_branch: r.branchId ?? null, p_limit: r.limit, p_offset: r.offset,
  })
  if (error) throw error
  return data as GeneralLedger
}

export async function fetchDashboard(r: ReportRange): Promise<DashboardSummary> {
  const { data, error } = await db().rpc('dashboard_summary', { p_org: r.orgId, p_from: r.from, p_to: r.to, p_branch: r.branchId ?? null })
  if (error) throw error
  return data as DashboardSummary
}

export async function fetchIntegrityCheck(orgId: string) {
  const { data, error } = await db().rpc('accounting_integrity_check', { p_org: orgId })
  if (error) throw error
  return (data ?? []) as { check_name: string; entry_id: string | null; detail: string }[]
}
