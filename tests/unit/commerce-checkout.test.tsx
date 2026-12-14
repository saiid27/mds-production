import { act } from 'react'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { vi } from 'vitest'
import i18n from '@/i18n'
import { WorkspaceContext } from '@/features/organizations/workspace-context'
import { CommercePage } from '@/features/commerce/commerce-page'
import { fetchCommerce, postCommerce } from '@/services/commerce'
import type { Organization } from '@/types/domain'
vi.mock('@/services/commerce', () => ({ fetchCommerce: vi.fn(), postCommerce: vi.fn(), fetchCommerceLines: vi.fn().mockResolvedValue([{ item_id: 'item', item_name: 'Tea', quantity: '1', unit_price: '150', total: '150' }]), saveWarehouse: vi.fn(), saveCommerceItem: vi.fn(), saveCommerceSettings: vi.fn() }))
vi.mock('@/services/organizations', async importOriginal => ({ ...await importOriginal<typeof import('@/services/organizations')>(), fetchBranches: vi.fn().mockResolvedValue([{ id: 'branch', name: 'Main', is_headquarters: true }]) }))
vi.mock('@/features/printing/use-print', () => ({ usePrint: () => ({ print: vi.fn().mockResolvedValue(true), printing: false }) }))
const document = { id: 'sale', kind: 'pos' as const, number: 'POS-2026-000001', total: '150', cost: '100', currency: 'MRU', customer_name: null, created_at: '2026-12-14T12:00:00Z', journal_entry_id: 'journal' }
beforeEach(async () => {
  await act(() => i18n.changeLanguage('en'))
  vi.mocked(postCommerce).mockReset()
  vi.mocked(fetchCommerce).mockResolvedValue({ items: [{ id: 'item', sku: 'TEA', name: 'Tea', sale_price: '150', is_active: true }], warehouses: [{ id: 'warehouse', name: 'Main', branch_id: 'branch' }], stock: [{ item_id: 'item', warehouse_id: 'warehouse', quantity: '1', value: '100' }], documents: [], settings: null })
})
function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><WorkspaceContext.Provider value={{ organization: { id: 'org', name: 'Shop', base_currency: 'MRU' } as Organization, branchId: null, can: permission => permission === 'pos.use', isModuleEnabled: () => true }}><MemoryRouter initialEntries={['/app/m/pos']}><Routes><Route path="/app/m/:module" element={<CommercePage />} /></Routes></MemoryRouter></WorkspaceContext.Provider></QueryClientProvider>)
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
