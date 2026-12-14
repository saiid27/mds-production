import { requireSupabase } from '@/lib/supabase'
const db = () => requireSupabase()
export interface CommerceItem { id: string; sku: string; name: string; sale_price: string; is_active: boolean }
export interface Warehouse { id: string; name: string; branch_id: string }
export interface Stock { warehouse_id: string; item_id: string; quantity: string; value: string }
export interface CommerceDocument { id: string; kind: 'opening' | 'receipt' | 'sale' | 'pos' | 'sale_return'; number: string; customer_name: string | null; total: string; cost: string; currency: string; created_at: string; journal_entry_id: string | null; party_id?: string | null; outstanding?: string; paid_amount?: string; paid_at_post?: string; returned_total?: string; net_total?: string; payment_status?: string; due_date?: string | null; reason?: string | null; original_id?: string | null }
export interface CommerceLine { item_id: string; item_name: string; quantity: string; unit_price: string; total: string }
export type CommerceSettings = Record<'cash_account_id' | 'inventory_account_id' | 'revenue_account_id' | 'cogs_account_id' | 'opening_account_id', string | null> & Partial<Record<'receivable_account_id' | 'payable_account_id', string | null>>
export const fetchCommerce = (orgId: string) => rpc<{ items: CommerceItem[]; warehouses: Warehouse[]; stock: Stock[]; documents: CommerceDocument[]; settings: CommerceSettings | null }>('commerce_snapshot', { p_org: orgId })

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db().rpc(name, args)
  if (error) throw error
  return data as T
}
export const saveCommerceItem = (orgId: string, item: Partial<CommerceItem>) => rpc<string>('commerce_save_item', { p_org: orgId, p: item })
export const saveWarehouse = (orgId: string, name: string, branchId: string) => rpc<string>('commerce_save_warehouse', { p_org: orgId, p_name: name, p_branch: branchId })
export const saveCommerceSettings = (orgId: string, settings: CommerceSettings) => rpc<void>('commerce_save_settings', { p_org: orgId, p: settings })
export interface Checkout { kind: 'opening' | 'receipt' | 'sale' | 'pos'; warehouse_id: string; customer_name?: string; party_id?: string; paid_amount?: string; due_date?: string; lines: { item_id: string; quantity: string; unit_price?: string }[] }
export const postCommerce = (orgId: string, input: Checkout, key: string) => rpc<CommerceDocument>('commerce_post', { p_org: orgId, p: input, p_key: key })
export const fetchCommerceLines = (orgId: string, id: string) => rpc<CommerceLine[]>('commerce_document_lines', { p_org: orgId, p_document: id })

export interface Party { id: string; kind: 'customer' | 'supplier'; name: string; phone: string | null; address: string | null; is_active: boolean; balance: string }
export interface Invoice { can_write?: boolean; document: CommerceDocument; issuer: { name: string; legal_name?: string; address?: string; city?: string; phone?: string; tax_id?: string }; party: Partial<Party>; branch: string; original_number: string | null; lines: (CommerceLine & { sku?: string; returned_quantity: string })[]; payments: { id: string; number: string; amount: string; created_at: string; reference?: string }[]; returns: CommerceDocument[] }
export interface InvoiceFilters { search?: string; party?: string; status?: string; from?: string; to?: string; offset?: number }
export const listInvoices = (org: string, f: InvoiceFilters = {}) => rpc<{ total: number; rows: CommerceDocument[] }>('commerce_list_invoices', { p_org: org, p_search: f.search || null, p_party: f.party || null, p_status: f.status || null, p_from: f.from || null, p_to: f.to || null, p_limit: 25, p_offset: f.offset ?? 0 })
export const getInvoice = (org: string, id: string) => rpc<Invoice>('commerce_get_invoice', { p_org: org, p_document: id })
export const listParties = (org: string, kind: Party['kind']) => rpc<Party[]>('commerce_list_parties', { p_org: org, p_kind: kind })
export const saveParty = (org: string, party: Partial<Party>) => rpc<string>('commerce_save_party', { p_org: org, p: party })
export const payInvoice = (org: string, id: string, amount: string, reference: string, key: string) => rpc<{ id: string; number: string; outstanding: string }>('commerce_pay_invoice', { p_org: org, p_document: id, p_amount: amount, p_reference: reference, p_key: key })
export const returnSale = (org: string, id: string, lines: { item_id: string; quantity: string }[], reason: string, key: string) => rpc<CommerceDocument>('commerce_return_sale', { p_org: org, p_document: id, p_lines: lines, p_reason: reason, p_key: key })
export const operationStatus = (org: string, key: string) => rpc<{ found: boolean; document?: CommerceDocument }>('commerce_operation_status', { p_org: org, p_key: key })

export const cancelCheckout = (org: string, key: string) => rpc<{ found: boolean; cancelled?: boolean; document?: CommerceDocument }>('commerce_cancel_checkout', { p_org: org, p_key: key })
