import { useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Decimal from 'decimal.js'
import { toast } from 'sonner'
import { useWorkspace } from '@/features/organizations/workspace-context'
import { PageHeader } from '@/components/layout/page-header'
import { Button } from '@/components/ui/button'
import { Input, NativeSelect } from '@/components/ui/input'
import { Spinner } from '@/components/ui/misc'
import { ErrorState } from '@/components/ui/states'
import { getInvoice, listInvoices, payInvoice, returnSale } from '@/services/commerce'
import { formatMoney, formatDateTime } from '@/lib/format'
import { errorMessage } from '@/lib/errors'
import { usePrint } from '@/features/printing/use-print'
import type { Paper } from '@/lib/printing/types'
import { downloadReceiptPdf } from '@/lib/printing/pdf-download'
import { invoiceReceipt } from './invoice-print'

export function InvoicesPage() {
  const { organization, can } = useWorkspace()
  const { t, i18n } = useTranslation()
  const [params, setParams] = useSearchParams()
  const [search, setSearch] = useState(''); const [status, setStatus] = useState(''); const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [offset, setOffset] = useState(0)
  const party = params.get('party') || undefined
  const selected = params.get('invoice')
  const invoices = useQuery({ queryKey: ['org', organization.id, 'invoices', search, status, from, to, offset, party], queryFn: () => listInvoices(organization.id, { search, status, from, to, offset, party }) })
  const money = (v: string) => formatMoney(v, organization.base_currency, i18n.language)
  const open = (id: string | null) => setParams(p => { const n = new URLSearchParams(p); if (id) n.set('invoice', id); else n.delete('invoice'); return n })
  return <div className="space-y-4"><PageHeader title={t('commerce:registry')} description={t('commerce:registry_note')} />
    <div className="grid gap-3 sm:grid-cols-4"><label>{t('commerce:search')}<Input value={search} onChange={e => { setSearch(e.target.value); setOffset(0) }} /></label><label>{t('commerce:status')}<NativeSelect value={status} onChange={e => { setStatus(e.target.value); setOffset(0) }}>{['','due','paid','returned'].map(v => <option key={v} value={v}>{t(`commerce:filter_${v || 'all'}`)}</option>)}</NativeSelect></label><label>{t('commerce:from')}<Input type="date" value={from} onChange={e => { setFrom(e.target.value); setOffset(0) }} /></label><label>{t('commerce:to')}<Input type="date" value={to} onChange={e => { setTo(e.target.value); setOffset(0) }} /></label></div>
    {invoices.isLoading && <Spinner />}{invoices.error && <ErrorState title={t('common:error_title')} message={errorMessage(invoices.error, t)} />}
    <div className="overflow-x-auto rounded border"><table className="w-full text-start text-sm"><thead><tr>{['invoice','date','customer','total','paid','outstanding','status'].map(k => <th className="p-3 text-start" key={k}>{t(`commerce:${k}`)}</th>)}<th /></tr></thead><tbody>{invoices.data?.rows.map(d => <tr key={d.id} className="border-t"><td className="p-3">{d.number}<p>{t(`commerce:kind_${d.kind}`)}</p></td><td className="p-3">{formatDateTime(d.created_at, i18n.language)}</td><td className="p-3">{d.customer_name || t('commerce:walk_in')}</td><td className="p-3">{money(d.total)}</td><td className="p-3">{money(d.paid_amount ?? d.total)}</td><td className="p-3">{money(d.outstanding ?? '0')}</td><td className="p-3">{t(`commerce:status_${d.payment_status || 'paid'}`)}</td><td className="p-3"><Button variant="outline" onClick={() => open(d.id)}>{t('commerce:view')}</Button></td></tr>)}</tbody></table></div>
    {!invoices.isLoading && invoices.data?.total === 0 && <p>{t('commerce:empty')}</p>}
    <div className="flex items-center gap-3"><Button variant="outline" disabled={!offset} onClick={() => setOffset(Math.max(0,offset-25))}>{t('commerce:previous')}</Button><span>{invoices.data?.total ? offset + 1 : 0} / {invoices.data?.total ?? 0}</span><Button variant="outline" disabled={offset+25 >= (invoices.data?.total ?? 0)} onClick={() => setOffset(offset+25)}>{t('commerce:next')}</Button></div>
    {selected && <InvoiceDetail key={organization.id + selected} id={selected} onClose={() => open(null)} writable={can('sales.manage') || can('purchases.manage') || can('treasury.manage')} />}
  </div>
}

function InvoiceDetail({ id, onClose, writable }: { id: string; onClose: () => void; writable: boolean }) {
  const { organization, can } = useWorkspace(); const { t, i18n } = useTranslation(); const client = useQueryClient()
  const invoice = useQuery({ queryKey: ['org', organization.id, 'invoice', id], queryFn: () => getInvoice(organization.id, id) })
  const [amount, setAmount] = useState(''); const [reference, setReference] = useState(''); const [reason, setReason] = useState(''); const [quantities, setQuantities] = useState<Record<string,string>>({}); const [chosenPaper,setPaper] = useState<Paper | null>(null); const [downloading,setDownloading] = useState(false)
  const request = useRef<{ signature: string; key: string } | null>(null)
  const { print, printing, profile } = usePrint()
  const paper = chosenPaper ?? profile?.paper ?? 'a4'
  const keyFor = (p: unknown) => { const signature = JSON.stringify(p); if (request.current?.signature !== signature) request.current = { signature, key: crypto.randomUUID() }; return request.current.key }
  const invalidate = async () => { request.current = null; setAmount(''); setReference(''); setQuantities({}); setReason(''); await client.invalidateQueries({ queryKey: ['org', organization.id] }); toast.success(t('commerce:posted')) }
  const payment = useMutation({ mutationFn: () => payInvoice(organization.id,id,amount,reference,keyFor(['pay',amount,reference])), onSuccess: invalidate, onError: e => toast.error(errorMessage(e,t)) })
  const returned = useMutation({ mutationFn: () => { const lines = Object.entries(quantities).filter(([,q]) => Number(q)>0).map(([item_id,quantity]) => ({item_id,quantity})); return returnSale(organization.id,id,lines,reason,keyFor(['return',lines,reason])) }, onSuccess: invalidate, onError: e => toast.error(errorMessage(e,t)) })
  const download = async () => { if (!invoice.data) return; setDownloading(true); try { await downloadReceiptPdf(invoiceReceipt(invoice.data,i18n.language,t),paper) } catch(e) { toast.error(errorMessage(e,t)) } finally { setDownloading(false) } }
  const busy = payment.isPending || returned.isPending
  const d = invoice.data?.document
  const money = (v: string | undefined) => formatMoney(v || '0', d?.currency || organization.base_currency, i18n.language)
  return <section role="region" aria-label={t('commerce:invoice')} className="space-y-4 rounded border bg-card p-4"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-bold">{d?.number || t('commerce:invoice')}</h2><Button variant="outline" onClick={onClose} disabled={busy}>{t('common:close')}</Button></div>
    {invoice.isLoading && <Spinner />}{invoice.error && <ErrorState title={t('common:error_title')} message={errorMessage(invoice.error,t)} />}
    {invoice.data && d && <><p>{invoice.data.issuer.name} — {invoice.data.branch} — {d.customer_name}</p><p>{formatDateTime(d.created_at,i18n.language)} {d.due_date && ` · ${t('commerce:due_date')}: ${d.due_date}`}</p><p>{t('commerce:total')}: {money(d.total)} · {t('commerce:returned_total')}: {money(d.returned_total)} · {t('commerce:paid')}: {money(d.paid_amount)} · <strong>{t('commerce:outstanding')}: {money(d.outstanding)}</strong></p>
      <div className="overflow-x-auto"><table className="w-full text-start"><thead><tr>{['item','quantity','price','total','returned_quantity'].map(k => <th key={k} className="p-2 text-start">{t(`commerce:${k}`)}</th>)}</tr></thead><tbody>{invoice.data.lines.map(l => <tr key={l.item_id}><td className="p-2">{l.sku} — {l.item_name}</td><td className="p-2">{l.quantity}</td><td className="p-2">{money(l.unit_price)}</td><td className="p-2">{money(l.total)}</td><td className="p-2">{l.returned_quantity}</td></tr>)}</tbody></table></div>
      <div className="flex flex-wrap gap-2"><NativeSelect aria-label={t('commerce:paper')} value={paper} onChange={e => setPaper(e.target.value as Paper)}>{['a4','a5','80mm','58mm'].map(p => <option key={p} value={p}>{p.toUpperCase()}</option>)}</NativeSelect><Button loading={printing} onClick={() => void print('invoice',id,invoiceReceipt(invoice.data!,i18n.language,t),paper)}>{t('commerce:print_receipt')}</Button><Button variant="outline" loading={downloading} onClick={() => void download()}>{t('commerce:download_pdf')}</Button></div>
      {invoice.data.payments.length > 0 && <div><h3 className="font-bold">{t('commerce:payments')}</h3>{invoice.data.payments.map(p => <p key={p.id}>{p.number} — {formatDateTime(p.created_at,i18n.language)} — {money(p.amount)} — {p.reference}</p>)}</div>}
      {invoice.data.returns.map(r => <p key={r.id}>{t('commerce:credit_note')}: {r.number} — {money(r.total)} · {t('commerce:refund')}: {money(r.paid_at_post)}</p>)}
      {writable && invoice.data.can_write !== false && Number(d.outstanding)>0 && <form className="grid gap-3 rounded border p-3 sm:grid-cols-3" onSubmit={e => { e.preventDefault(); payment.mutate() }}><h3 className="font-bold sm:col-span-3">{t(d.kind === 'receipt' ? 'commerce:supplier_payment' : 'commerce:collect_payment')}</h3><label>{t('commerce:amount')}<Input type="number" min="0.01" step="0.01" max={d.outstanding} required value={amount} disabled={busy} onChange={e => setAmount(e.target.value)} /></label><label>{t('commerce:reference')}<Input maxLength={200} value={reference} disabled={busy} onChange={e => setReference(e.target.value)} /></label><Button type="submit" loading={payment.isPending} disabled={busy}>{t('commerce:confirm_payment')}</Button><p className="sm:col-span-3 text-sm">{t('commerce:collection_note')}</p></form>}
      {invoice.data.can_write !== false && can('sales.manage') && (d.kind==='sale' || d.kind==='pos') && invoice.data.lines.some(l => new Decimal(l.quantity).gt(l.returned_quantity)) && <form className="space-y-3 rounded border p-3" onSubmit={e => { e.preventDefault(); returned.mutate() }}><h3 className="font-bold">{t('commerce:return_sale')}</h3><p>{t('commerce:return_note')}</p>{invoice.data.lines.map(l => { const remaining = new Decimal(l.quantity).minus(l.returned_quantity); return remaining.gt(0) && <label key={l.item_id} className="block">{l.item_name} ({t('commerce:available')}: {remaining.toString()})<Input type="number" min="0" max={remaining.toString()} step="0.0001" disabled={busy} value={quantities[l.item_id] ?? ''} onChange={e => setQuantities({...quantities,[l.item_id]:e.target.value})} /></label> })}<label className="block">{t('commerce:reason')}<Input required minLength={3} maxLength={500} value={reason} disabled={busy} onChange={e => setReason(e.target.value)} /></label><Button type="submit" disabled={busy || !Object.values(quantities).some(q => Number(q)>0)} loading={returned.isPending}>{t('commerce:confirm_return')}</Button></form>}
    </>}
  </section>
}
