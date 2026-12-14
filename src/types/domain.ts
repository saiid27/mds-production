/**
 * Domain types mirroring the PostgreSQL schema (supabase/migrations).
 * NUMERIC values arrive from PostgREST as JSON numbers or strings; they are
 * typed `string | number` and always handled through Decimal (lib/money.ts).
 * When a Supabase project is linked, `npm run db:types` generates the full
 * database types into src/types/database.generated.ts.
 */
export type Numeric = string | number
export type Language = 'ar' | 'fr' | 'en'

export type Industry =
  | 'retail' | 'supermarket' | 'wholesale' | 'distribution' | 'restaurant' | 'cafe' | 'pharmacy'
  | 'healthcare' | 'clinic' | 'construction' | 'transportation' | 'education' | 'services'
  | 'freelancer' | 'individual' | 'nonprofit' | 'manufacturing' | 'enterprise' | 'other'

export type ModuleCode =
  | 'accounting' | 'sales' | 'purchases' | 'inventory' | 'pos' | 'expenses' | 'banking' | 'treasury'
  | 'hr' | 'payroll' | 'assets' | 'projects' | 'budgets' | 'manufacturing' | 'taxes' | 'documents' | 'ai'
  | 'restaurant' | 'pharmacy' | 'healthcare' | 'distribution' | 'construction' | 'education'
  | 'transportation' | 'nonprofit'

export interface Profile {
  id: string
  full_name: string
  phone: string | null
  preferred_language: Language
  last_organization_id: string | null
}

export interface Organization {
  id: string
  name: string
  legal_name: string | null
  industry: Industry
  country_code: string
  city: string | null
  address: string | null
  phone: string | null
  email: string | null
  tax_id: string | null
  registration_number: string | null
  logo_path: string | null
  base_currency: string
  fiscal_year_start_month: number
  accounting_basis: 'accrual' | 'cash'
  default_language: Language
  is_demo: boolean
  status: 'active' | 'suspended' | 'archived'
  created_at: string
}

export interface OrganizationSettings {
  organization_id: string
  require_journal_approval: boolean
  allow_self_approval: boolean
  journal_number_prefix: string
  invoice_number_prefix: string
  inventory_costing_method: 'weighted_average' | 'fifo'
  coa_template: string
  opening_balance_date: string | null
  retained_earnings_account_id: string | null
}

export interface Branch {
  id: string
  organization_id: string
  code: string
  name: string
  city: string | null
  address: string | null
  phone: string | null
  is_headquarters: boolean
  is_active: boolean
}

export interface Role {
  id: string
  organization_id: string
  key: string
  name: string
  description: string | null
  is_system: boolean
}

export interface RolePermission {
  role_id: string
  permission_code: string
}

export interface Permission {
  code: string
  module: string
  description: string
  sort_order: number
}

export interface MemberRoleRef {
  role_id: string
  key: string
  name: string
  branch_id: string | null
}

export interface Member {
  member_id: string
  user_id: string
  phone: string | null
  email: string | null
  full_name: string | null
  is_owner: boolean
  status: 'active' | 'suspended'
  job_title: string | null
  created_at: string
  roles: MemberRoleRef[]
}

export interface Invitation {
  id: string
  organization_id: string
  phone: string | null
  email: string | null
  role_id: string
  branch_id: string | null
  status: 'pending' | 'accepted' | 'revoked' | 'expired'
  expires_at: string
  created_at: string
}

export interface Currency {
  code: string
  name_en: string
  name_fr: string
  name_ar: string
  symbol: string
  decimal_places: number
  is_legacy: boolean
}

export type AccountType = 'asset' | 'liability' | 'equity' | 'revenue' | 'expense'

export const ACCOUNT_SUBTYPES: Record<AccountType, string[]> = {
  asset: ['cash', 'bank', 'receivable', 'inventory', 'current_asset', 'fixed_asset', 'accumulated_depreciation', 'non_current_asset'],
  liability: ['payable', 'tax_payable', 'current_liability', 'non_current_liability'],
  equity: ['equity', 'retained_earnings'],
  revenue: ['operating_revenue', 'other_income'],
  expense: ['cost_of_sales', 'operating_expense', 'depreciation_expense', 'other_expense'],
}

export interface Account {
  id: string
  organization_id: string
  code: string
  name: string
  name_translations: Partial<Record<Language, string>>
  account_type: AccountType
  account_subtype: string
  parent_id: string | null
  description: string | null
  is_postable: boolean
  is_control: boolean
  currency_code: string | null
  is_active: boolean
  is_system: boolean
}

export interface CostCenter {
  id: string
  organization_id: string
  code: string
  name: string
  is_active: boolean
}

export interface FiscalYear {
  id: string
  organization_id: string
  name: string
  start_date: string
  end_date: string
  status: 'open' | 'closed'
  closing_entry_id: string | null
  closed_at: string | null
}

export interface FiscalPeriod {
  id: string
  fiscal_year_id: string
  period_number: number
  name: string
  start_date: string
  end_date: string
  status: 'open' | 'closed'
}

export interface ExchangeRate {
  id: string
  organization_id: string
  currency_code: string
  rate_date: string
  rate: Numeric
  source: string
}

export type JournalStatus = 'draft' | 'pending_approval' | 'approved' | 'posted'
export type JournalEntryType = 'manual' | 'opening' | 'adjustment' | 'accrual' | 'closing' | 'reversal' | 'system'

export interface JournalEntry {
  id: string
  organization_id: string
  branch_id: string | null
  entry_number: string | null
  entry_date: string
  entry_type: JournalEntryType
  description: string
  reference: string | null
  source_type: string | null
  currency_code: string
  exchange_rate: Numeric
  total_debit: Numeric
  total_credit: Numeric
  base_total_debit: Numeric
  base_total_credit: Numeric
  status: JournalStatus
  reversal_of_id: string | null
  reversed_by_id: string | null
  rejection_reason: string | null
  created_by: string | null
  submitted_by: string | null
  approved_by: string | null
  posted_by: string | null
  posted_at: string | null
  created_at: string
}

export interface JournalLine {
  id: string
  journal_entry_id: string
  line_number: number
  account_id: string
  description: string | null
  debit: Numeric
  credit: Numeric
  base_debit: Numeric
  base_credit: Numeric
  branch_id: string | null
  cost_center_id: string | null
  department_id: string | null
}

export interface JournalEntryWithLines extends JournalEntry {
  journal_entry_lines: JournalLine[]
}

export interface JournalLineInput {
  account_id: string
  description?: string
  debit?: string
  credit?: string
  branch_id?: string | null
  cost_center_id?: string | null
}

export interface JournalEntryInput {
  id?: string
  organization_id: string
  entry_date: string
  description: string
  reference?: string
  entry_type: 'manual' | 'opening' | 'adjustment' | 'accrual'
  currency_code: string
  exchange_rate?: string
  branch_id?: string | null
  lines: JournalLineInput[]
}

export interface SaveJournalResult {
  id: string
  status: JournalStatus
  total_debit: Numeric
  total_credit: Numeric
  base_total_debit: Numeric
  base_total_credit: Numeric
  exchange_rate: Numeric
  balanced: boolean
  idempotent_replay?: boolean
}

export interface TrialBalanceRow {
  account_id: string
  code: string
  name: string
  name_translations: Partial<Record<Language, string>>
  account_type: AccountType
  account_subtype: string
  opening_debit: Numeric
  opening_credit: Numeric
  period_debit: Numeric
  period_credit: Numeric
  closing_debit: Numeric
  closing_credit: Numeric
}

export interface StatementRow {
  account_id: string | null
  code: string | null
  name: string
  name_translations: Partial<Record<Language, string>>
  account_type: AccountType
  account_subtype: string
  amount?: Numeric
  balance?: Numeric
}

export interface LedgerLine {
  rn: number
  entry_id: string
  entry_number: string
  entry_date: string
  entry_type: JournalEntryType
  entry_description: string
  description: string | null
  debit: Numeric
  credit: Numeric
  currency_code: string
  base_debit: Numeric
  base_credit: Numeric
  running_balance: Numeric
}

export interface GeneralLedger {
  account: { id: string; code: string; name: string; name_translations: Partial<Record<Language, string>>; account_type: AccountType }
  opening_balance: Numeric
  total_debit: Numeric
  total_credit: Numeric
  closing_balance: Numeric
  total_count: number
  lines: LedgerLine[]
}

export interface DashboardSummary {
  has_data: boolean
  period: { from: string; to: string }
  profit_and_loss: {
    revenue: Numeric
    other_income: Numeric
    cost_of_sales: Numeric
    operating_expenses: Numeric
    other_expenses: Numeric
  }
  position: {
    cash: Numeric
    bank: Numeric
    receivables: Numeric
    payables: Numeric
    inventory: Numeric
    tax_liabilities: Numeric
    total_assets: Numeric
    total_liabilities: Numeric
    equity: Numeric
  }
  monthly: { month: string; revenue: Numeric; expenses: Numeric; cash_in: Numeric; cash_out: Numeric }[]
  expense_distribution: { account_id: string; code: string; name: string; name_translations: Partial<Record<Language, string>>; amount: Numeric }[]
  pending_approvals: number
  recent_entries: { id: string; entry_number: string; entry_date: string; description: string; amount: Numeric; entry_type: JournalEntryType }[]
}

export interface AuditLog {
  id: number
  organization_id: string | null
  actor_id: string | null
  action: string
  target_table: string | null
  target_id: string | null
  old_values: Record<string, unknown> | null
  new_values: Record<string, unknown> | null
  created_at: string
}
