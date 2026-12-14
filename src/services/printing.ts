import { requireSupabase } from '@/lib/supabase'
import type { PrinterProfile, PrintStrategy } from '@/lib/printing/types'

const db = () => requireSupabase()

export type PrintDocumentType = 'test' | 'journal_entry' | 'report' | 'subscription_receipt' | 'sale_receipt' | 'invoice'

export interface PrintJob {
  id: string
  document_type: PrintDocumentType
  document_id: string | null
  copy_number: number
  is_reprint: boolean
  strategy: PrintStrategy
  status: 'sent' | 'failed'
  error_code: string | null
  printer_profile_id: string | null
  created_at: string
}

export type PrinterProfileInput = Omit<PrinterProfile, 'id' | 'organization_id'>

const PROFILE_COLUMNS = 'id, organization_id, branch_id, name, printer_type, connection, paper, copies, density, margin_mm, render_mode, code_page, auto_print, open_cash_drawer, auto_cut, footer_message, mark_duplicates, is_default'

export async function fetchPrinterProfiles(orgId: string): Promise<PrinterProfile[]> {
  const { data, error } = await db().from('printer_profiles').select(PROFILE_COLUMNS).eq('organization_id', orgId).order('name')
  if (error) throw error
  return (data ?? []).map((p) => ({ ...p, margin_mm: Number(p.margin_mm) })) as PrinterProfile[]
}

export async function savePrinterProfile(orgId: string, input: PrinterProfileInput, id?: string): Promise<void> {
  // Only one default per scope: clear the previous default first.
  if (input.is_default) {
    let q = db().from('printer_profiles').update({ is_default: false }).eq('organization_id', orgId).eq('is_default', true)
    q = input.branch_id ? q.eq('branch_id', input.branch_id) : q.is('branch_id', null)
    if (id) q = q.neq('id', id)
    const { error } = await q
    if (error) throw error
  }
  const { error } = id
    ? await db().from('printer_profiles').update(input).eq('organization_id', orgId).eq('id', id)
    : await db().from('printer_profiles').insert({ ...input, organization_id: orgId })
  if (error) throw error
}

export async function deletePrinterProfile(orgId: string, id: string) {
  const { error } = await db().from('printer_profiles').delete().eq('organization_id', orgId).eq('id', id)
  if (error) throw error
}

export async function recordPrintJob(p: {
  orgId: string; documentType: PrintDocumentType; documentId: string | null; profileId: string | null; branchId: string | null
  strategy: PrintStrategy; status: 'sent' | 'failed'; errorCode?: string | null
}): Promise<{ id: string; copy_number: number; is_reprint: boolean }> {
  const { data, error } = await db().rpc('record_print_job', {
    p_org: p.orgId, p_document_type: p.documentType, p_document_id: p.documentId, p_printer_profile: p.profileId,
    p_branch: p.branchId, p_strategy: p.strategy, p_status: p.status, p_error_code: p.errorCode ?? null,
  })
  if (error) throw error
  return data as { id: string; copy_number: number; is_reprint: boolean }
}

export async function printCount(orgId: string, documentType: PrintDocumentType, documentId: string | null): Promise<number> {
  const { data, error } = await db().rpc('print_count', { p_org: orgId, p_document_type: documentType, p_document_id: documentId })
  if (error) throw error
  return data as number
}

export async function fetchPrintJobs(orgId: string, limit = 50): Promise<PrintJob[]> {
  const { data, error } = await db().from('print_jobs').select('id, document_type, document_id, copy_number, is_reprint, strategy, status, error_code, printer_profile_id, created_at')
    .eq('organization_id', orgId).order('created_at', { ascending: false }).limit(limit)
  if (error) throw error
  return (data ?? []) as PrintJob[]
}
