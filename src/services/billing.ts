import { requireSupabase } from '@/lib/supabase'

const db = () => requireSupabase()

export type AccessState = 'trial' | 'active' | 'expired' | 'none' | 'suspended' | 'archived'
export type PaymentStatus = 'draft' | 'pending' | 'under_review' | 'approved' | 'rejected' | 'cancelled'

export interface BillingOverview {
  state: AccessState
  plan: { id: string; code: string; name: string; name_translations: Record<string, string>; is_trial: boolean } | null
  period_start: string | null
  period_end: string | null
  trial: { starts_at: string; ends_at: string } | null
  is_owner: boolean
  can_manage: boolean
  phone_verified: boolean
  trial_eligible: boolean
  open_requests: number
  unread_notifications: number
  support: { support_phone?: string; support_whatsapp?: string; support_email?: string; support_hours?: string; trial_enabled?: boolean; receipt_issuer_name?: string; receipt_issuer_details?: string }
}

export interface Plan {
  id: string
  code: string
  name: string
  name_translations: Record<string, string>
  description: string | null
  billing_period: 'trial' | 'monthly' | 'quarterly' | 'annual' | 'custom'
  duration_months: number | null
  duration_days: number | null
  price: string
  currency: string
  is_trial: boolean
  is_active: boolean
  max_users: number | null
  features: string[]
  sort_order: number
}

export interface PaymentMethod {
  id: string
  code: string
  name: string
  kind: 'mobile_money' | 'bank_transfer' | 'cash' | 'other'
  recipient_name: string | null
  recipient_phone: string | null
  recipient_account: string | null
  instructions: string | null
  instructions_translations: Record<string, string>
  logo_path: string | null
  qr_path: string | null
  is_active: boolean
  sort_order: number
}

export interface PaymentRequest {
  id: string
  organization_id: string
  plan_id: string
  payment_method_id: string
  amount: string
  currency: string
  transaction_reference: string
  payment_date: string
  sender_phone: string | null
  notes: string | null
  status: PaymentStatus
  evidence_path: string | null
  evidence_mime: string | null
  submitted_at: string | null
  decided_at: string | null
  rejection_reason: string | null
  previous_request_id: string | null
  created_at: string
}

export interface SubscriptionReceipt {
  id: string
  receipt_number: string
  organization_id: string
  payment_request_id: string
  plan_name: string
  payment_method: string
  amount: string
  currency: string
  period_start: string
  period_end: string
  issued_at: string
}

export interface MerchantNotification {
  id: string
  kind: 'payment_approved' | 'payment_rejected' | 'subscription_extended' | 'account_suspended' | 'account_restored' | 'support_reply' | 'plan_changed'
  payload: Record<string, unknown>
  read_at: string | null
  created_at: string
}

/** Localised plan name (falls back to the configured name). */
export function planName(plan: Pick<Plan, 'name' | 'name_translations'> | null | undefined, lang: string): string {
  if (!plan) return ''
  return plan.name_translations?.[lang] || plan.name
}

/** Whole days left until `end` (0 when past). */
export function daysLeft(end: string | null | undefined, now: Date = new Date()): number {
  if (!end) return 0
  return Math.max(0, Math.ceil((new Date(end).getTime() - now.getTime()) / 86_400_000))
}

/** Reminder thresholds before expiry (days). */
export const EXPIRY_REMINDER_DAYS = [7, 3, 1] as const

/** Which reminder applies: 7, 3 or 1 day(s) before expiry, else null. */
export function expiryReminder(end: string | null | undefined, now: Date = new Date()): 7 | 3 | 1 | null {
  if (!end || new Date(end).getTime() <= now.getTime()) return null
  const d = daysLeft(end, now)
  if (d <= 1) return 1
  if (d <= 3) return 3
  if (d <= 7) return 7
  return null
}

export const hasAccess = (state: AccessState | undefined) => state === 'active' || state === 'trial'

// ---------------------------------------------------------------------------
// Proof of payment
// ---------------------------------------------------------------------------
export const EVIDENCE_MAX_BYTES = 5 * 1024 * 1024
export const EVIDENCE_TYPES: Record<string, string[]> = {
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/webp': ['webp'],
  'application/pdf': ['pdf'],
}

/** Client-side pre-check; the database and the storage bucket enforce the same rules. */
export function validateEvidenceFile(file: Pick<File, 'name' | 'type' | 'size'>): 'invalid_evidence_file' | null {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  const allowed = EVIDENCE_TYPES[file.type]
  if (!allowed || !allowed.includes(ext)) return 'invalid_evidence_file'
  if (file.size < 1 || file.size > EVIDENCE_MAX_BYTES) return 'invalid_evidence_file'
  return null
}

export function evidencePath(orgId: string, requestId: string, file: Pick<File, 'type'>): string {
  const ext = EVIDENCE_TYPES[file.type]![0]
  return `${orgId}/${requestId}/${crypto.randomUUID()}.${ext}`
}

// ---------------------------------------------------------------------------
// Queries & commands
// ---------------------------------------------------------------------------
export async function fetchBillingOverview(orgId: string): Promise<BillingOverview> {
  const { data, error } = await db().rpc('get_billing_overview', { p_org: orgId })
  if (error) throw error
  return data as BillingOverview
}

export async function fetchPlans(): Promise<Plan[]> {
  const { data, error } = await db().from('subscription_plans').select('*').eq('is_active', true).eq('is_trial', false)
    .order('sort_order').order('price')
  if (error) throw error
  return (data ?? []) as Plan[]
}

export async function fetchPaymentMethods(): Promise<PaymentMethod[]> {
  const { data, error } = await db().from('payment_methods').select('*').eq('is_active', true).order('sort_order')
  if (error) throw error
  return (data ?? []) as PaymentMethod[]
}

export async function startFreeTrial(orgId: string): Promise<{ starts_at: string; ends_at: string }> {
  const { data, error } = await db().rpc('start_free_trial', { p_org: orgId })
  if (error) throw error
  return data as { starts_at: string; ends_at: string }
}

export interface PaymentRequestInput {
  orgId: string
  planId: string
  methodId: string
  amount: string
  currency: string
  reference: string
  paymentDate: string
  senderPhone: string | null
  notes: string | null
  previousId: string | null
}

export async function createPaymentRequest(i: PaymentRequestInput): Promise<string> {
  const { data, error } = await db().rpc('create_payment_request', {
    p_org: i.orgId, p_plan: i.planId, p_method: i.methodId, p_amount: i.amount, p_currency: i.currency,
    p_reference: i.reference, p_payment_date: i.paymentDate, p_sender_phone: i.senderPhone, p_notes: i.notes,
    p_previous: i.previousId,
  })
  if (error) throw error
  return data as string
}

/** Uploads the evidence to the PRIVATE payment-evidence bucket. */
export async function uploadEvidence(orgId: string, requestId: string, file: File): Promise<string> {
  const path = evidencePath(orgId, requestId, file)
  const { error } = await db().storage.from('payment-evidence').upload(path, file, { contentType: file.type, upsert: false })
  if (error) throw Object.assign(new Error('upload_failed'), { cause: error })
  return path
}

export async function submitPaymentRequest(id: string, path: string, file: Pick<File, 'type' | 'size'>) {
  const { error } = await db().rpc('submit_payment_request', { p_id: id, p_evidence_path: path, p_mime: file.type, p_size: file.size })
  if (error) throw error
}

export async function cancelPaymentRequest(id: string) {
  const { error } = await db().rpc('cancel_payment_request', { p_id: id })
  if (error) throw error
}

export async function fetchPaymentRequests(orgId: string): Promise<PaymentRequest[]> {
  const { data, error } = await db().from('payment_requests').select('*').eq('organization_id', orgId)
    .neq('status', 'draft').order('created_at', { ascending: false }).limit(100)
  if (error) throw error
  return (data ?? []) as PaymentRequest[]
}

export async function fetchReceipts(orgId: string): Promise<SubscriptionReceipt[]> {
  const { data, error } = await db().from('subscription_receipts').select('*').eq('organization_id', orgId)
    .order('issued_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as SubscriptionReceipt[]
}

export async function fetchNotifications(orgId: string): Promise<MerchantNotification[]> {
  const { data, error } = await db().from('merchant_notifications').select('id, kind, payload, read_at, created_at')
    .eq('organization_id', orgId).order('created_at', { ascending: false }).limit(30)
  if (error) throw error
  return (data ?? []) as MerchantNotification[]
}

export async function markNotificationsRead(orgId: string) {
  const { error } = await db().rpc('mark_notifications_read', { p_org: orgId })
  if (error) throw error
}

/** Short-lived signed URL for a private object (evidence, QR codes, logos). */
export async function signedUrl(bucket: 'payment-evidence' | 'platform-assets' | 'organization-files', path: string, seconds = 300) {
  const { data, error } = await db().storage.from(bucket).createSignedUrl(path, seconds)
  if (error) throw error
  return data.signedUrl
}

// ---------------------------------------------------------------------------
// Support
// ---------------------------------------------------------------------------
export interface SupportTicket {
  id: string
  organization_id: string
  subject: string
  category: 'account' | 'billing' | 'technical' | 'other'
  status: 'open' | 'answered' | 'closed'
  created_at: string
  last_message_at: string
}

export interface SupportMessage {
  id: string
  body: string
  is_staff: boolean
  author_id: string
  created_at: string
}

export async function fetchTickets(orgId: string): Promise<SupportTicket[]> {
  const { data, error } = await db().from('support_tickets').select('*').eq('organization_id', orgId).order('last_message_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as SupportTicket[]
}

export async function fetchTicketMessages(ticketId: string): Promise<SupportMessage[]> {
  const { data, error } = await db().from('support_messages').select('id, body, is_staff, author_id, created_at').eq('ticket_id', ticketId).order('created_at')
  if (error) throw error
  return (data ?? []) as SupportMessage[]
}

export async function createTicket(orgId: string, subject: string, category: string, body: string): Promise<string> {
  const { data, error } = await db().rpc('create_support_ticket', { p_org: orgId, p_subject: subject, p_category: category, p_body: body })
  if (error) throw error
  return data as string
}

export async function addTicketMessage(ticketId: string, body: string) {
  const { error } = await db().rpc('add_support_message', { p_ticket: ticketId, p_body: body })
  if (error) throw error
}
