import { requireSupabase } from '@/lib/supabase'
import type { AccessState, PaymentMethod, PaymentStatus, Plan } from '@/services/billing'

/**
 * Platform administration. Every call goes through a SECURITY DEFINER RPC that
 * checks the caller's platform role, permission and MFA level (aal2): nothing
 * here is authorised by the frontend.
 */
const db = () => requireSupabase()

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await db().rpc(fn, args)
  if (error) throw error
  return data as T
}

export const PLATFORM_PERMISSIONS = [
  'platform.dashboard.view', 'platform.merchants.view', 'platform.merchants.manage', 'platform.subscriptions.manage',
  'platform.payments.view', 'platform.payments.review', 'platform.plans.manage', 'platform.payment_methods.manage',
  'platform.support.manage', 'platform.reports.view', 'platform.audit.view', 'platform.security.view',
  'platform.settings.manage', 'platform.admins.manage', 'platform.roles.manage',
] as const
export type PlatformPermission = (typeof PLATFORM_PERMISSIONS)[number]
export const SYSTEM_ROLES = ['super_admin', 'payment_admin', 'merchant_admin', 'support_admin'] as const

/** i18n key for a platform permission code (dots are key separators). */
export const permissionKey = (code: string) => `admin:permissions.${code.replaceAll('.', '_')}`

export interface AdminMe {
  is_admin: boolean
  role_key?: string
  role_name?: string
  mfa_satisfied?: boolean
  permissions?: PlatformPermission[]
}
export const fetchAdminMe = () => rpc<AdminMe>('admin_me')

// --- dashboard & reports ------------------------------------------------------
export interface MoneyRow { currency: string; total: number | string; this_month?: number | string | null; count?: number }
export interface DashboardStats {
  merchants_total: number
  states: Partial<Record<AccessState, number>>
  new_registrations_30d: number
  payments: { pending: number; approved: number; rejected: number }
  revenue: MoneyRow[]
  upcoming_expirations: { organization_id: string; name: string; period_end: string; state: AccessState }[]
  recent_registrations: { organization_id: string; name: string; created_at: string; state: AccessState }[]
}
export const fetchDashboardStats = () => rpc<DashboardStats>('admin_dashboard_stats')

export interface PlatformReport {
  from: string
  to: string
  collections: { currency: string; count: number; total: number | string }[]
  by_month: { month: string; currency: string; count: number; total: number | string }[]
  by_plan: { plan: string; currency: string; count: number; total: number | string }[]
  by_method: { method: string; currency: string; count: number; total: number | string }[]
  mrr: { currency: string; mrr: number | string }[]
  active_paid: number
  active_trials: number
  expired: number
  renewals: { ended: number; renewed: number }
  conversions: { trials: number; converted: number }
}
export const fetchPlatformReport = (from: string, to: string) => rpc<PlatformReport>('admin_platform_report', { p_from: from, p_to: to })

// --- merchants ----------------------------------------------------------------
export interface MerchantRow {
  organization_id: string
  organization_name: string
  owner_id: string | null
  owner_name: string | null
  owner_phone: string | null
  state: AccessState
  plan_name: string | null
  period_end: string | null
  registered_at: string
  open_requests: number
  total: number
}
export interface MerchantFilters {
  search?: string; state?: string; plan?: string; registeredFrom?: string; registeredTo?: string; expiresFrom?: string; expiresTo?: string
}
export const PAGE_SIZE = 25
export const fetchMerchants = (f: MerchantFilters, page = 0) =>
  rpc<MerchantRow[]>('admin_list_merchants', {
    p_search: f.search || null, p_state: f.state || null, p_plan: f.plan || null,
    p_registered_from: f.registeredFrom || null, p_registered_to: f.registeredTo || null,
    p_expires_from: f.expiresFrom || null, p_expires_to: f.expiresTo || null,
    p_limit: PAGE_SIZE, p_offset: page * PAGE_SIZE,
  })

export interface MerchantDetail {
  organization: { id: string; name: string; legal_name: string | null; status: string; country_code: string | null; city: string | null; industry: string | null; created_at: string }
  state: AccessState
  subscription: { plan_id: string | null; plan_name: string | null; period_start: string | null; period_end: string | null } | null
  owners: { user_id: string; full_name: string | null; phone: string | null; phone_verified: boolean; email: string | null; registered_at: string; last_sign_in_at: string | null }[]
  member_count: number
  other_organizations: { id: string; name: string }[]
  periods: { kind: string; plan: string | null; starts_at: string; ends_at: string; reason: string | null; created_at: string }[]
  trial: { starts_at: string; ends_at: string; phone: string } | null
  payments: { id: string; amount: number | string; currency: string; status: PaymentStatus; plan: string; submitted_at: string | null; decided_at: string | null }[]
  suspensions: { action: string; reason: string; created_at: string; actor: string | null }[]
  notes: { body: string; created_at: string; author: string | null }[]
  tickets: { id: string; subject: string; status: string; last_message_at: string }[]
}
export const fetchMerchant = (orgId: string) => rpc<MerchantDetail>('admin_get_merchant', { p_org: orgId })
export const extendSubscription = (orgId: string, days: number, reason: string) =>
  rpc<string>('admin_extend_subscription', { p_org: orgId, p_days: days, p_reason: reason })
export const changePlan = (orgId: string, planId: string, reason: string) =>
  rpc<void>('admin_change_plan', { p_org: orgId, p_plan: planId, p_reason: reason })
export const setMerchantStatus = (orgId: string, status: 'active' | 'suspended', reason: string) =>
  rpc<void>('admin_set_merchant_status', { p_org: orgId, p_status: status, p_reason: reason })
export const addMerchantNote = (orgId: string, body: string) => rpc<void>('admin_add_merchant_note', { p_org: orgId, p_body: body })

// --- payments -----------------------------------------------------------------
export interface PaymentRow {
  id: string
  organization_id: string
  organization_name: string
  merchant_name: string | null
  merchant_phone: string | null
  plan_name: string
  method_name: string
  amount: number | string
  currency: string
  transaction_reference: string
  payment_date: string
  status: PaymentStatus
  submitted_at: string | null
  decided_at: string | null
  total: number
}
export const fetchPaymentQueue = (status: string | null, search: string, page = 0) =>
  rpc<PaymentRow[]>('admin_list_payment_requests', { p_status: status, p_search: search || null, p_limit: PAGE_SIZE, p_offset: page * PAGE_SIZE })

export interface PaymentDetail {
  request: {
    id: string; organization_id: string; amount: number | string; currency: string; plan_price: number | string; plan_currency: string
    transaction_reference: string; payment_date: string; sender_phone: string | null; notes: string | null; status: PaymentStatus
    evidence_path: string | null; evidence_mime: string | null; evidence_size: number | null; previous_request_id: string | null
    submitted_at: string | null; review_started_at: string | null; decided_at: string | null; rejection_reason: string | null; submitted_by: string
  }
  organization: { id: string; name: string; status: string; created_at: string }
  merchant: { full_name: string | null; phone: string | null; email: string | null } | null
  plan: Plan
  method: { id: string; name: string; kind: PaymentMethod['kind'] }
  subscription: { state: AccessState; period_end: string | null }
  receipt: { receipt_number: string; period_start: string; period_end: string } | null
  reviewer: string | null
  history: { id: string; amount: number | string; currency: string; status: PaymentStatus; submitted_at: string | null; decided_at: string | null; plan: string; rejection_reason: string | null }[]
}
export const fetchPaymentDetail = (id: string) => rpc<PaymentDetail>('admin_get_payment_request', { p_id: id })
export const startReview = (id: string) => rpc<void>('admin_start_payment_review', { p_id: id })
export const approvePayment = (id: string) =>
  rpc<{ receipt_number: string; period_start: string; period_end: string }>('admin_approve_payment', { p_id: id })
export const rejectPayment = (id: string, reason: string) => rpc<void>('admin_reject_payment', { p_id: id, p_reason: reason })

// --- catalogue ------------------------------------------------------------------
export async function fetchAllPlans(): Promise<Plan[]> {
  const { data, error } = await db().from('subscription_plans').select('*').order('sort_order').order('price')
  if (error) throw error
  return (data ?? []) as Plan[]
}
export async function fetchAllMethods(): Promise<PaymentMethod[]> {
  const { data, error } = await db().from('payment_methods').select('*').order('sort_order')
  if (error) throw error
  return (data ?? []) as PaymentMethod[]
}
export const savePlan = (p: Record<string, unknown>) => rpc<string>('admin_save_plan', { p })
export const savePaymentMethod = (p: Record<string, unknown>) => rpc<string>('admin_save_payment_method', { p })

const ASSET_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }
export const MAX_ASSET_BYTES = 1024 * 1024
/** Uploads a payment-method logo or QR image to the private platform-assets bucket. */
export async function uploadPlatformAsset(file: File): Promise<string> {
  const ext = ASSET_TYPES[file.type]
  if (!ext || file.size > MAX_ASSET_BYTES) throw new Error('invalid_asset_file')
  const path = `payment-methods/${crypto.randomUUID()}.${ext}`
  const { error } = await db().storage.from('platform-assets').upload(path, file, { contentType: file.type, upsert: false })
  if (error) throw new Error('upload_failed')
  return path
}

// --- support ------------------------------------------------------------------
export interface AdminTicketRow {
  id: string; organization_id: string; organization_name: string; subject: string; category: string
  status: 'open' | 'answered' | 'closed'; opened_by_name: string | null; created_at: string; last_message_at: string; total: number
}
export const fetchAdminTickets = (status: string | null, page = 0) =>
  rpc<AdminTicketRow[]>('admin_list_tickets', { p_status: status, p_limit: PAGE_SIZE, p_offset: page * PAGE_SIZE })
export interface AdminTicketDetail {
  ticket: AdminTicketRow & { opened_by_phone: string | null }
  messages: { id: string; body: string; is_staff: boolean; author: string | null; created_at: string }[]
}
export const fetchAdminTicket = (id: string) => rpc<AdminTicketDetail>('admin_get_ticket', { p_id: id })
export const replyTicket = (id: string, body: string, close: boolean) => rpc<void>('admin_reply_ticket', { p_id: id, p_body: body, p_close: close })

// --- audit ----------------------------------------------------------------------
export interface AuditRow {
  id: number; category: string; action: string; actor_id: string | null; actor_name: string | null; organization_id: string | null
  organization_name: string | null; target_type: string | null; target_id: string | null; details: Record<string, unknown>; created_at: string; total: number
}
export const fetchAuditLog = (category: string | null, page = 0) =>
  rpc<AuditRow[]>('admin_audit_log', { p_category: category, p_organization: null, p_limit: PAGE_SIZE, p_offset: page * PAGE_SIZE })

// --- administrators, roles, settings -----------------------------------------
export interface AdminRow {
  user_id: string; full_name: string | null; phone: string | null; email: string | null; role_id: string; role_key: string; role_name: string
  status: 'active' | 'suspended'; created_at: string; last_sign_in_at: string | null
}
export const fetchAdmins = () => rpc<AdminRow[]>('admin_list_admins')
export const addAdmin = (identifier: string, roleKey: string) => rpc<string>('admin_add_admin', { p_identifier: identifier, p_role_key: roleKey })
export const updateAdmin = (userId: string, roleKey: string, status: 'active' | 'suspended') =>
  rpc<void>('admin_update_admin', { p_user: userId, p_role_key: roleKey, p_status: status })
export const removeAdmin = (userId: string) => rpc<void>('admin_remove_admin', { p_user: userId })

export interface RoleRow { id: string; key: string; name: string; description: string | null; is_system: boolean; permissions: string[]; admin_count: number }
export const fetchRoles = () => rpc<RoleRow[]>('admin_list_roles')
export const saveRole = (r: { id: string | null; key: string; name: string; description: string | null; permissions: string[] }) =>
  rpc<string>('admin_save_role', { p_id: r.id, p_key: r.key, p_name: r.name, p_description: r.description, p_permissions: r.permissions })
export const deleteRole = (id: string) => rpc<void>('admin_delete_role', { p_id: id })

export type PlatformSettings = Record<string, unknown>
export const fetchSettings = () => rpc<PlatformSettings>('admin_get_settings')
export const updateSettings = (p: PlatformSettings) => rpc<void>('admin_update_settings', { p })

export const revokeMerchantSessions = (orgId: string, reason: string) => rpc<number>('admin_revoke_merchant_sessions', { p_org: orgId, p_reason: reason })
