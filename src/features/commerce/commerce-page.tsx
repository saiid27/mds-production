import { AuthContext } from '@/features/auth/auth-context'
import { currencyDecimals } from '@/lib/money'
import { useContext, useState } from 'react'
import { useParams, Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import Decimal from 'decimal.js'
import { toast } from 'sonner'
import { PageHeader } from '@/components/layout/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, NativeSelect } from '@/components/ui/input'
import { ErrorState } from '@/components/ui/states'
import { Spinner } from '@/components/ui/misc'
import { useWorkspace } from '@/features/organizations/workspace-context'
import { useBranches } from '@/features/organizations/use-workspace'
import { fetchAccounts } from '@/services/accounting'
import { cancelCheckout, fetchCommerce, getInvoice, listParties, operationStatus, postCommerce, saveCommerceItem, saveCommerceSettings, saveWarehouse, type Checkout, type CommerceDocument, type CommerceItem, type CommerceSettings } from '@/services/commerce'
import { formatDateTime, formatMoney } from '@/lib/format'
import { errorMessage } from '@/lib/errors'
import { usePrint } from '@/features/printing/use-print'
import { invoiceReceipt } from './invoice-print'
import { PartyForm } from './parties-page'
import { NotFoundContent } from '@/features/common/not-found'

const MODULES = ['sales', 'inventory', 'warehouses', 'pos', 'purchases']
const ACCOUNT_FIELDS = ['cash_account_id', 'inventory_account_id', 'revenue_account_id', 'cogs_account_id', 'opening_account_id', 'receivable_account_id', 'payable_account_id'] as const
const DEFAULT_SETTINGS: CommerceSettings = { cash_account_id: null, inventory_account_id: null, revenue_account_id: null, cogs_account_id: null, opening_account_id: null }

function SettingsForm({ initial, orgId }: { initial: CommerceSettings | null; orgId: string }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const [settings, setSettings] = useState<CommerceSettings>(initial ?? DEFAULT_SETTINGS)
  const accounts = useQuery({ queryKey: ['org', orgId, 'accounts'], queryFn: () => fetchAccounts(orgId) })
  const save = useMutation({ mutationFn: () => saveCommerceSettings(orgId, settings), onSuccess: async () => { await client.invalidateQueries({ queryKey: ['org', orgId] }); toast.success(t('common:saved')) }, onError: e => toast.error(errorMessage(e, t)) })
  return <details className="rounded border p-3" open={!initial || ACCOUNT_FIELDS.some(k => !initial[k])}><summary className="cursor-pointer font-semibold">{t('commerce:settings')}</summary><form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={e => { e.preventDefault(); save.mutate() }}>
    {ACCOUNT_FIELDS.map(key => <label key={key}>{t(`commerce:${key}`)}<NativeSelect required value={settings[key] ?? ''} onChange={e => setSettings({ ...settings, [key]: e.target.value })}><option value="">{t('common:select')}</option>{accounts.data?.filter(a => a.is_active && a.is_postable).map(a => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}</NativeSelect></label>)}
    {accounts.error && <p role="alert">{errorMessage(accounts.error, t)}</p>}<Button type="submit" loading={save.isPending}>{t('common:save')}</Button>
  </form></details>
}

function ItemForm({ orgId, item, onDone }: { orgId: string; item?: CommerceItem; onDone: () => void }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const [draft, setDraft] = useState({ id: item?.id, sku: item?.sku ?? '', name: item?.name ?? '', sale_price: item?.sale_price ?? '0', is_active: item?.is_active ?? true })
  const save = useMutation({ mutationFn: () => saveCommerceItem(orgId, draft), onSuccess: async () => { await client.invalidateQueries({ queryKey: ['org', orgId, 'commerce'] }); onDone() }, onError: e => toast.error(errorMessage(e, t)) })
  return <form className="grid gap-3 rounded border p-4 sm:grid-cols-3" onSubmit={e => { e.preventDefault(); save.mutate() }}><label>{t('commerce:sku')}<Input required maxLength={80} value={draft.sku} onChange={e => setDraft({ ...draft, sku: e.target.value })} /></label><label>{t('commerce:name')}<Input required maxLength={200} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label><label>{t('commerce:price')}<Input type="number" min="0" step="0.0001" required value={draft.sale_price} onChange={e => setDraft({ ...draft, sale_price: e.target.value })} /></label><label className="flex gap-2"><input type="checkbox" checked={draft.is_active} onChange={e => setDraft({ ...draft, is_active: e.target.checked })} />{t('commerce:active')}</label><Button type="submit" loading={save.isPending}>{t('common:save')}</Button><Button type="button" variant="outline" onClick={onDone}>{t('common:cancel')}</Button></form>
}

function CommerceWorkspacePage() {
  const { module = '' } = useParams()
  const { t, i18n } = useTranslation()
  const { organization, can, isModuleEnabled, branchId } = useWorkspace()
  const orgId = organization.id
  const baseModule = module === 'warehouses' || module === 'purchases' ? 'inventory' : module
  const permitted = can(module === 'pos' ? 'pos.use' : baseModule === 'inventory' ? 'inventory.view' : 'sales.view')
  const enabled = MODULES.includes(module) && isModuleEnabled(baseModule) && permitted
  const data = useQuery({ queryKey: ['org', orgId, 'commerce'], queryFn: () => fetchCommerce(orgId), enabled })
  const branches = useBranches(orgId)
  const client = useQueryClient()
  const [editing, setEditing] = useState<CommerceItem | 'new' | null>(null)
  const [warehouse, setWarehouse] = useState('')
  const [warehouseName, setWarehouseName] = useState('')
  const [warehouseBranch, setWarehouseBranch] = useState('')
  const [customer, setCustomer] = useState('')
  const [partyId, setPartyId] = useState('')
  const [paymentMode, setPaymentMode] = useState('cash')
  const [paid, setPaid] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [addParty, setAddParty] = useState(false)
  const [cart, setCart] = useState<{ item_id: string; quantity: string; unit_price: string }[]>([])
  const [selection, setSelection] = useState('')
  const [last, setLast] = useState<CommerceDocument | null>(null)
  const [opening, setOpening] = useState(module === 'purchases')
  const [receipt, setReceipt] = useState(module === 'purchases')
  const partyKind = opening && receipt ? 'supplier' : 'customer'
  const parties = useQuery({ queryKey: ['org', orgId, 'parties', partyKind], queryFn: () => listParties(orgId, partyKind), enabled: enabled && (!opening || receipt) })
  const auth = useContext(AuthContext)
  const storageKey = `mds.checkout:${auth?.user?.id ?? 'session'}:${orgId}:${module}`
  const [pending, setPending] = useState<{ key: string; payload: Checkout } | null>(() => {
    try { return JSON.parse(sessionStorage.getItem(storageKey) || 'null') } catch { return null }
  })
  const { print, printing } = usePrint()
  const allowedWarehouses = (data.data?.warehouses ?? []).filter(w => !branchId || w.branch_id === branchId)
  const warehouseId = allowedWarehouses.find(w => w.id === warehouse)?.id ?? allowedWarehouses[0]?.id ?? ''
  const canSell = module === 'pos' ? can('pos.use') : can('sales.manage')
  const canOpen = can('inventory.manage') && can('accounting.journal.post')
  const canReceive = canOpen || can('purchases.manage')
  const checkout = useMutation({ mutationFn: async () => {
    const payload: Checkout = { kind: opening ? receipt ? 'receipt' : 'opening' : module === 'pos' ? 'pos' : 'sale', warehouse_id: warehouseId, customer_name: customer.trim(), ...(partyId ? { party_id: partyId } : {}), ...((!opening || receipt) && paymentMode !== 'cash' ? { paid_amount: paymentMode === 'credit' ? '0' : paid, ...(dueDate ? { due_date: dueDate } : {}) } : {}), lines: cart.map(row => ({ item_id: row.item_id, quantity: row.quantity, ...(opening ? { unit_price: row.unit_price } : {}) })) }
    if (pending) {
      const status = await operationStatus(orgId, pending.key)
      if (status.found && status.document) return status.document
      return postCommerce(orgId, pending.payload, pending.key)
    }
    const next = { key: crypto.randomUUID(), payload }
    sessionStorage.setItem(storageKey, JSON.stringify(next))
    setPending(next)
    return postCommerce(orgId, payload, next.key)
  }, onSuccess: async result => { setLast(result); setCart([]); setPartyId(''); setPaymentMode('cash'); setPaid(''); setDueDate(''); setCustomer(''); setPending(null); sessionStorage.removeItem(storageKey); await client.invalidateQueries({ queryKey: ['org', orgId] }); toast.success(t('commerce:posted')) }, onError: e => { toast.error(errorMessage(e, t)); void client.invalidateQueries({ queryKey: ['org', orgId, 'commerce'] }) } })
  const cancelPending = useMutation({ mutationFn: async () => {
    if (!pending) return
    const result = await cancelCheckout(orgId, pending.key)
    if (result.document) { setLast(result.document); setCart([]) }
    setPending(null); sessionStorage.removeItem(storageKey)
    await client.invalidateQueries({ queryKey: ['org', orgId] })
  }, onError: e => toast.error(errorMessage(e,t)) })
  const warehouseSave = useMutation({ mutationFn: () => saveWarehouse(orgId, warehouseName, warehouseBranch || branches.data?.find(b => b.is_headquarters)?.id || ''), onSuccess: async () => { setWarehouseName(''); await client.invalidateQueries({ queryKey: ['org', orgId, 'commerce'] }) }, onError: e => toast.error(errorMessage(e, t)) })
  if (!MODULES.includes(module)) return <NotFoundContent />
  if (!enabled) return <ErrorState title={t('common:forbidden_title')} message={t('commerce:access_required')} />
  if (data.isLoading) return <Spinner />
  if (data.error || !data.data) return <ErrorState title={t('common:error_title')} message={errorMessage(data.error, t)} onRetry={() => void data.refetch()} retryLabel={t('common:retry')} />
  const snapshot = data.data
  const activeItems = snapshot.items.filter(item => item.is_active)
  const quantityFor = (id: string) => snapshot.stock.find(s => s.item_id === id && s.warehouse_id === warehouseId)?.quantity ?? '0'
  const total = cart.reduce((sum, row) => {
    const item = snapshot.items.find(i => i.id === row.item_id)
    try { return sum.plus(new Decimal(row.quantity || 0).times(opening ? row.unit_price || 0 : item?.sale_price ?? 0).toDecimalPlaces(currencyDecimals(organization.base_currency), Decimal.ROUND_HALF_UP)) } catch { return sum }
  }, new Decimal(0))
  const add = () => {
    if (!selection || cart.some(row => row.item_id === selection)) return
    setCart([...cart, { item_id: selection, quantity: '1', unit_price: '0' }]); setSelection('')
  }
  const printReceipt = async (document: CommerceDocument) => {
    try {
      const invoice = await getInvoice(orgId, document.id)
      await print('invoice', document.id, invoiceReceipt(invoice, i18n.language, t))
    } catch (e) { toast.error(errorMessage(e, t)) }
  }
  const sales = snapshot.documents.filter(doc => doc.kind === 'sale' || doc.kind === 'pos')
  return <div className="space-y-4">
    <PageHeader title={t(`app:nav.items.${module}`)} description={t('commerce:scope')} /><Link className="inline-block underline" to="/app/m/invoices">{t('commerce:registry')}</Link>
    {can('org.settings.manage') && <SettingsForm orgId={orgId} initial={snapshot.settings} />}
    <label className="block max-w-md">{t('commerce:warehouse')}<NativeSelect value={warehouseId} onChange={e => { setWarehouse(e.target.value); setCart([]) }}><option value="">{t('common:select')}</option>{allowedWarehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</NativeSelect></label>
    {pending && <p role="alert" className="rounded border p-3">{t('commerce:pending_checkout')}<Button disabled={checkout.isPending} onClick={() => checkout.mutate()}>{t('commerce:recover_checkout')}</Button><Button variant="outline" disabled={checkout.isPending || cancelPending.isPending} onClick={() => cancelPending.mutate()}>{t('commerce:cancel_pending')}</Button></p>}
    {!warehouseId && <p className="text-sm">{t('commerce:create_warehouse_first')}</p>}
    {module === 'warehouses' && can('inventory.manage') && <form className="flex flex-wrap gap-3 rounded border p-4" onSubmit={e => { e.preventDefault(); warehouseSave.mutate() }}><label>{t('commerce:name')}<Input required value={warehouseName} onChange={e => setWarehouseName(e.target.value)} /></label><label>{t('commerce:branch')}<NativeSelect value={warehouseBranch || branches.data?.find(b => b.is_headquarters)?.id || ''} onChange={e => setWarehouseBranch(e.target.value)}>{branches.data?.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</NativeSelect></label><Button type="submit" loading={warehouseSave.isPending}>{t('commerce:add_warehouse')}</Button></form>}
    {module === 'inventory' && <>
      {can('inventory.manage') && <Button onClick={() => setEditing('new')}>{t('commerce:add_item')}</Button>}
      {editing && <ItemForm key={typeof editing === 'string' ? 'new' : editing.id} orgId={orgId} item={typeof editing === 'string' ? undefined : editing} onDone={() => setEditing(null)} />}
      <div className="overflow-x-auto rounded border"><table className="w-full text-start text-sm"><thead><tr>{['sku', 'name', 'price', 'quantity', 'value'].map(k => <th key={k} className="p-3 text-start">{t(`commerce:${k}`)}</th>)}<th /></tr></thead><tbody>{snapshot.items.map(item => <tr key={item.id} className="border-t"><td className="p-3">{item.sku}</td><td className="p-3">{item.name}</td><td className="p-3">{formatMoney(item.sale_price, organization.base_currency, i18n.language)}</td><td className="p-3">{quantityFor(item.id)}</td><td className="p-3">{formatMoney(snapshot.stock.find(s => s.item_id === item.id && s.warehouse_id === warehouseId)?.value ?? 0, organization.base_currency, i18n.language)}</td><td>{can('inventory.manage') && <Button variant="ghost" onClick={() => setEditing(item)}>{t('commerce:edit')}</Button>}</td></tr>)}</tbody></table></div>
      {canOpen && <div className="flex flex-wrap gap-2"><Button variant="outline" onClick={() => { if (!pending) { setOpening(true); setReceipt(false); setCart([]); setPartyId(''); setPaymentMode('cash'); setPaid(''); setDueDate('') } }}>{t('commerce:opening_stock')}</Button><Button variant="outline" onClick={() => { if (!pending) { setOpening(true); setReceipt(true); setCart([]); setPartyId(''); setPaymentMode('cash'); setPaid(''); setDueDate('') } }}>{t('commerce:stock_receipt')}</Button></div>}
    </>}
    {(module === 'sales' || module === 'pos' || opening) && (canSell || opening && (receipt ? canReceive : canOpen)) && <Card><CardHeader><CardTitle>{t(opening ? receipt ? 'commerce:stock_receipt' : 'commerce:opening_stock' : 'commerce:new_sale')}</CardTitle></CardHeader><CardContent className="space-y-3"><fieldset disabled={!!pending || checkout.isPending || cancelPending.isPending} className="contents">
      <Link className="block underline" to="/app/m/invoices">{t('commerce:registry')}</Link>
      <p className="text-sm text-muted-foreground">{t(opening ? receipt ? 'commerce:receipt_note' : 'commerce:opening_note' : 'commerce:cash_note')}</p>
      {!opening && <label className="block">{t('commerce:customer')}<Input value={customer} onChange={e => setCustomer(e.target.value)} maxLength={200} /></label>}
      {(!opening || receipt) && <div className="grid gap-3 rounded border p-3 sm:grid-cols-2">
        <label>{t(partyKind === 'customer' ? 'commerce:party_customer' : 'commerce:party_supplier')}<NativeSelect value={partyId} onChange={e => setPartyId(e.target.value)}><option value="">{t('common:select')}</option>{parties.data?.filter(p => p.is_active).map(p => <option key={p.id} value={p.id}>{p.name} — {p.phone}</option>)}</NativeSelect></label>
        <label>{t('commerce:payment_mode')}<NativeSelect value={paymentMode} onChange={e => setPaymentMode(e.target.value)}>{['cash','credit','mixed'].map(m => <option key={m} value={m}>{t(`commerce:mode_${m}`)}</option>)}</NativeSelect></label>
        {paymentMode === 'mixed' && <label>{t('commerce:paid_now')}<Input type="number" min="0" max={total.toString()} step="0.01" value={paid} onChange={e => setPaid(e.target.value)} /></label>}
        {paymentMode !== 'cash' && <><label>{t('commerce:due_date')}<Input type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} /></label><p>{t('commerce:credit_party_required')}</p></>}
        {can(partyKind === 'customer' ? 'customers.manage' : 'suppliers.manage') && <Button variant="outline" onClick={() => setAddParty(!addParty)}>{t('commerce:add_party')}</Button>}
        {addParty && <div className="sm:col-span-2"><PartyForm kind={partyKind} onDone={() => setAddParty(false)} /></div>}
      </div>}
      <div className="flex gap-2"><NativeSelect aria-label={t('commerce:item')} value={selection} onChange={e => setSelection(e.target.value)}><option value="">{t('commerce:select_item')}</option>{activeItems.map(item => <option key={item.id} value={item.id}>{item.sku} — {item.name} ({quantityFor(item.id)})</option>)}</NativeSelect><Button disabled={!selection || checkout.isPending} onClick={add}>{t('commerce:add')}</Button></div>
      {!activeItems.length && <p>{t('commerce:add_items_first')} <Link className="underline" to="/app/m/inventory">{t('app:nav.items.inventory')}</Link></p>}
      {cart.map((row, index) => <div key={row.item_id} className="grid items-end gap-2 rounded border p-3 sm:grid-cols-[1fr_120px_140px_auto]"><p>{snapshot.items.find(item => item.id === row.item_id)?.name}</p><label>{t('commerce:quantity')}<Input type="number" required min="0.0001" step="0.0001" value={row.quantity} disabled={checkout.isPending} onChange={e => setCart(cart.map((r, i) => i === index ? { ...r, quantity: e.target.value } : r))} /></label>{opening ? <label>{t('commerce:unit_cost')}<Input type="number" min="0" step="0.0001" value={row.unit_price} disabled={checkout.isPending} onChange={e => setCart(cart.map((r, i) => i === index ? { ...r, unit_price: e.target.value } : r))} /></label> : <span>{formatMoney(snapshot.items.find(i => i.id === row.item_id)?.sale_price ?? 0, organization.base_currency, i18n.language)}</span>}<Button variant="ghost" disabled={checkout.isPending} onClick={() => setCart(cart.filter((_, i) => i !== index))}>{t('commerce:remove')}</Button></div>)}
      </fieldset><p className="text-xl font-bold">{t('commerce:total')}: {formatMoney(total.toString(), organization.base_currency, i18n.language)}</p><Button loading={checkout.isPending} disabled={!pending && (!cart.length || !warehouseId || ((!opening || receipt) && paymentMode !== 'cash' && (!partyId || paymentMode === 'mixed' && !paid)))} onClick={() => checkout.mutate()}>{t(opening ? receipt ? 'commerce:post_receipt' : 'commerce:post_opening' : 'commerce:complete_sale')}</Button>
      {last && <div role="status" className="rounded border p-3"><p>{t('commerce:posted')}: {last.number} — {formatMoney(last.total, last.currency, i18n.language)}</p>{(last.kind === 'sale' || last.kind === 'pos') && <Button variant="outline" loading={printing} onClick={() => void printReceipt(last)}>{t('commerce:print_receipt')}</Button>}</div>}
    </CardContent></Card>}
    {(module === 'sales' || module === 'pos') && <Card><CardHeader><CardTitle>{t('commerce:history')}</CardTitle></CardHeader><CardContent className="space-y-2">{!sales.length && <p>{t('commerce:empty')}</p>}{sales.map(doc => <div key={doc.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-3"><div><p className="font-semibold">{doc.number}</p><p>{formatDateTime(doc.created_at, i18n.language)} — {doc.customer_name || t('commerce:walk_in')}</p><p>{formatMoney(doc.total, doc.currency, i18n.language)}</p></div><Button variant="outline" loading={printing} onClick={() => void printReceipt(doc)}>{t('commerce:print_receipt')}</Button></div>)}</CardContent></Card>}
  </div>
}

export function CommercePage() { const { organization } = useWorkspace(); const { module } = useParams(); return <CommerceWorkspacePage key={organization.id + ':' + module} /> }
