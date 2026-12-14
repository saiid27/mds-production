import { act } from 'react'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { vi } from 'vitest'
import i18n from '@/i18n'
import { WorkspaceContext } from '@/features/organizations/workspace-context'
import { CommercePage } from '@/features/commerce/commerce-page'
import { cancelCheckout, fetchCommerce, listParties, operationStatus, postCommerce } from '@/services/commerce'
import type { Organization } from '@/types/domain'
vi.mock('@/services/commerce', () => ({ cancelCheckout: vi.fn().mockResolvedValue({found:false,cancelled:true}), fetchCommerce: vi.fn(), postCommerce: vi.fn(), listParties: vi.fn().mockResolvedValue([]), operationStatus: vi.fn().mockResolvedValue({ found: false }), getInvoice: vi.fn().mockResolvedValue({document: {kind:'pos',number:'POS-2026-000001',total:'150',currency:'MRU',created_at:'2026-12-14T12:00:00Z'},issuer:{name:'Shop'},party:{},lines:[],payments:[],returns:[]}), fetchCommerceLines: vi.fn().mockResolvedValue([{ item_id: 'item', item_name: 'Tea', quantity: '1', unit_price: '150', total: '150' }]), saveWarehouse: vi.fn(), saveCommerceItem: vi.fn(), saveCommerceSettings: vi.fn() }))
vi.mock('@/services/organizations', async importOriginal => ({ ...await importOriginal<typeof import('@/services/organizations')>(), fetchBranches: vi.fn().mockResolvedValue([{ id: 'branch', name: 'Main', is_headquarters: true }]) }))
vi.mock('@/features/printing/use-print', () => ({ usePrint: () => ({ print: vi.fn().mockResolvedValue(true), printing: false }) }))
const document = { id: 'sale', kind: 'pos' as const, number: 'POS-2026-000001', total: '150', cost: '100', currency: 'MRU', customer_name: null, created_at: '2026-12-14T12:00:00Z', journal_entry_id: 'journal' }
beforeEach(async () => {
  sessionStorage.clear()
  vi.mocked(operationStatus).mockResolvedValue({found:false})
  vi.mocked(listParties).mockResolvedValue([])
  await act(() => i18n.changeLanguage('en'))
  vi.mocked(postCommerce).mockReset()
  vi.mocked(fetchCommerce).mockResolvedValue({ items: [{ id: 'item', sku: 'TEA', name: 'Tea', sale_price: '150', is_active: true }], warehouses: [{ id: 'warehouse', name: 'Main', branch_id: 'branch' }], stock: [{ item_id: 'item', warehouse_id: 'warehouse', quantity: '1', value: '100' }], documents: [], settings: null })
})
function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={client}><WorkspaceContext.Provider value={{ organization: { id: 'org', name: 'Shop', base_currency: 'MRU' } as Organization, branchId: null, can: permission => permission === 'pos.use', isModuleEnabled: () => true }}><MemoryRouter initialEntries={['/app/m/pos']}><Routes><Route path="/app/m/:module" element={<CommercePage />} /></Routes></MemoryRouter></WorkspaceContext.Provider></QueryClientProvider>)
}
it('a timeout retry reuses its operation key and printing does not create another sale', async () => {
  vi.mocked(postCommerce).mockRejectedValueOnce(new Error('network_error')).mockResolvedValue(document)
  setup()
  const item = await screen.findByLabelText('Item')
  fireEvent.change(item, { target: { value: 'item' } }); fireEvent.click(screen.getByRole('button', { name: 'Add', exact: true }))
  const submit = screen.getByRole('button', { name: 'Confirm payment and post sale' })
  fireEvent.click(submit)
  await waitFor(() => expect(postCommerce).toHaveBeenCalledTimes(1))
  await waitFor(() => expect(submit).not.toBeDisabled())
  const firstKey = vi.mocked(postCommerce).mock.calls[0]![2]
  fireEvent.click(submit)
  await screen.findByText(/POS-2026-000001/)
  expect(postCommerce).toHaveBeenCalledTimes(2)
  expect(vi.mocked(postCommerce).mock.calls[1]![2]).toBe(firstKey)
  expect(vi.mocked(postCommerce).mock.calls[1]![1]).toEqual({ kind: 'pos', warehouse_id: 'warehouse', customer_name: '', lines: [{ item_id: 'item', quantity: '1' }] })
  fireEvent.click(screen.getByRole('button', { name: 'Print / reprint receipt' }))
  await waitFor(() => expect(postCommerce).toHaveBeenCalledTimes(2))
  expect(submit).toBeDisabled()
})

it('recovers a committed checkout after reload without sending another post', async () => {
  vi.mocked(postCommerce).mockRejectedValueOnce(new Error('network_error'))
  const first = setup()
  const item = await screen.findByLabelText('Item')
  fireEvent.change(item,{target:{value:'item'}});fireEvent.click(screen.getByRole('button',{name:'Add',exact:true}));fireEvent.click(screen.getByRole('button',{name:'Confirm payment and post sale'}))
  await waitFor(()=>expect(postCommerce).toHaveBeenCalledTimes(1))
  await screen.findByRole('alert');first.unmount()
  vi.mocked(operationStatus).mockResolvedValue({found:true,document})
  setup();fireEvent.click(await screen.findByRole('button',{name:'Recover previous checkout'}))
  await screen.findByText(/POS-2026-000001/)
  expect(postCommerce).toHaveBeenCalledTimes(1)
  expect(sessionStorage.getItem('mds.checkout:session:org:pos')).toBeNull()
})
it('posts an entirely credit sale against the selected customer',async()=>{
 vi.mocked(listParties).mockResolvedValue([{id:'customer',kind:'customer',name:'Debtor',phone:null,address:null,is_active:true,balance:'0'}])
 vi.mocked(postCommerce).mockResolvedValue({...document,outstanding:'150',paid_amount:'0'})
 setup();const item=await screen.findByLabelText('Item');fireEvent.change(item,{target:{value:'item'}});fireEvent.click(screen.getByRole('button',{name:'Add',exact:true}))
 fireEvent.change(await screen.findByLabelText('Registered customer'),{target:{value:'customer'}})
 fireEvent.change(screen.getByLabelText('Payment terms'),{target:{value:'credit'}})
 fireEvent.click(screen.getByRole('button',{name:'Confirm payment and post sale'}))
 await waitFor(()=>expect(postCommerce).toHaveBeenCalledTimes(1))
 expect(vi.mocked(postCommerce).mock.calls[0]![1]).toMatchObject({party_id:'customer',paid_amount:'0'})
})
it('cancels an uncertain request through the server before allowing an edited sale',async()=>{
 vi.mocked(postCommerce).mockRejectedValueOnce(new Error('network_error')).mockResolvedValue(document)
 setup();const item=await screen.findByLabelText('Item');fireEvent.change(item,{target:{value:'item'}});fireEvent.click(screen.getByRole('button',{name:'Add',exact:true}));fireEvent.click(screen.getByRole('button',{name:'Confirm payment and post sale'}))
 await waitFor(()=>expect(postCommerce).toHaveBeenCalledTimes(1));const previous=vi.mocked(postCommerce).mock.calls[0]![2]
 fireEvent.click(await screen.findByRole('button',{name:'Check and cancel unposted request'}))
 await waitFor(()=>expect(cancelCheckout).toHaveBeenCalledWith('org',previous));await waitFor(()=>expect(screen.queryByRole('alert')).not.toBeInTheDocument())
 fireEvent.click(screen.getByRole('button',{name:'Confirm payment and post sale'}));await screen.findByText(/POS-2026-000001/)
 expect(vi.mocked(postCommerce).mock.calls[1]![2]).not.toBe(previous)
})
