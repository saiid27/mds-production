import { MemoryRouter } from 'react-router'
import { act } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { vi } from 'vitest'
import i18n from '@/i18n'
import { AdminContext } from '@/features/admin/admin-context'
import { PaymentMethodsPage } from '@/features/admin/admin-catalog-pages'
import { PaymentMethodDetails } from '@/features/billing/payment-method-details'
import { fetchAllMethods, savePaymentMethod } from '@/services/admin'
import type { PaymentMethod } from '@/services/billing'

vi.mock('@/services/admin', async importOriginal => ({ ...await importOriginal<typeof import('@/services/admin')>(), fetchAllMethods: vi.fn(), savePaymentMethod: vi.fn() }))
beforeEach(async () => {
  vi.mocked(fetchAllMethods).mockResolvedValue([])
  vi.mocked(savePaymentMethod).mockClear().mockResolvedValue('saved-method')
  await act(() => i18n.changeLanguage('en'))
})
function wrapper(children: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <MemoryRouter><QueryClientProvider client={client}><AdminContext.Provider value={{ me: { is_admin: true, mfa_satisfied: false }, can: () => true }}>{children}</AdminContext.Provider></QueryClientProvider></MemoryRouter>
}
it('admin without MFA can configure a payment number and preview merchant details', async () => {
  render(wrapper(<PaymentMethodsPage />))
  await screen.findByText('Add the method, recipient, payment number or account and instructions, then activate it to show customers. Eight-digit Mauritanian numbers are stored with +222.')
  fireEvent.click(screen.getByRole('button', { name: 'Create' }))
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Test wallet' } })
  fireEvent.change(screen.getByLabelText('Recipient name'), { target: { value: 'Test recipient' } })
  fireEvent.change(screen.getByLabelText('Recipient phone'), { target: { value: '36000801' } })
  fireEvent.change(screen.getByLabelText('Payment instructions'), { target: { value: 'Transfer then upload evidence' } })
  fireEvent.click(screen.getByRole('checkbox', { name: 'Active' }))
  expect(screen.getByText('+222 36 00 08 01')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(savePaymentMethod).toHaveBeenCalledWith(expect.objectContaining({ name: 'Test wallet', recipient_name: 'Test recipient', recipient_phone: '+22236000801', instructions: 'Transfer then upload evidence', is_active: true })))
})
it('merchant payment details display recipient, number and instructions', async () => {
  const method = { id: 'wallet', recipient_name: 'Merchant payee', recipient_phone: '+22236000802', recipient_account: 'ACCOUNT-123', instructions: 'Use your transaction reference', instructions_translations: {}, qr_path: null } as PaymentMethod
  render(wrapper(<PaymentMethodDetails method={method} />))
  expect(screen.getByText('Merchant payee')).toBeInTheDocument()
  expect(screen.getByText('+222 36 00 08 02')).toBeInTheDocument()
  expect(screen.getByText('ACCOUNT-123')).toBeInTheDocument()
  expect(screen.getByText('Use your transaction reference')).toBeInTheDocument()
})
