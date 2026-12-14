import { requireSupabase } from '@/lib/supabase'
const db = () => requireSupabase()
export interface CommerceItem { id: string; sku: string; name: string; sale_price: string; is_active: boolean }
export interface Warehouse { id: string; name: string; branch_id: string }
export interface Stock { warehouse_id: string; item_id: string; quantity: string; value: string }
export interface CommerceDocument { id: string; kind: 'opening' | 'receipt' | 'sale' | 'pos'; number: string; customer_name: string | null; total: string; cost: string; currency: string; created_at: string; journal_entry_id: string | null }
export interface CommerceLine { item_id: string; item_name: string; quantity: string; unit_price: string; total: string }
export type CommerceSettings = Record<'cash_account_id' | 'inventory_account_id' | 'revenue_account_id' | 'cogs_account_id' | 'opening_account_id', string | null>
export const fetchCommerce = (orgId: string) => rpc<{ items: CommerceItem[]; warehouses: Warehouse[]; stock: Stock[]; documents: CommerceDocument[]; settings: CommerceSettings | null }>('commerce_snapshot', { p_org: orgId })

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await db().rpc(name, args)
  if (error) throw error
  return data as T
}
export const saveCommerceItem = (orgId: string, item: Partial<CommerceItem>) => rpc<string>('commerce_save_item', { p_org: orgId, p: item })
export const saveWarehouse = (orgId: string, name: string, branchId: string) => rpc<string>('commerce_save_warehouse', { p_org: orgId, p_name: name, p_branch: branchId })
export const saveCommerceSettings = (orgId: string, settings: CommerceSettings) => rpc<void>('commerce_save_settings', { p_org: orgId, p: settings })
export interface Checkout { kind: 'opening' | 'receipt' | 'sale' | 'pos'; warehouse_id: string; customer_name?: string; lines: { item_id: string; quantity: string; unit_price?: string }[] }
export const postCommerce = (orgId: string, input: Checkout, key: string) => rpc<CommerceDocument>('commerce_post', { p_org: orgId, p: input, p_key: key })
export const fetchCommerceLines = (orgId: string, id: string) => rpc<CommerceLine[]>('commerce_document_lines', { p_org: orgId, p_document: id })
