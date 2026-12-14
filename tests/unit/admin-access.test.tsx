import { act } from 'react'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import i18n from '@/i18n'
import { AdminContext } from '@/features/admin/admin-context'
import { PlansPage, PaymentMethodsPage } from '@/features/admin/admin-catalog-pages'
import { AdminsPage, AdminRolesPage, PlatformSettingsPage } from '@/features/admin/admin-access-pages'
import { AdminAuditPage, SecurityEventsPage } from '@/features/admin/admin-audit-page'
import { AdminSupportPage } from '@/features/admin/admin-support-page'
import { PlatformReportsPage } from '@/features/admin/admin-reports-page'

beforeEach(async () => { await act(() => i18n.changeLanguage('en')) })
it.each([PlansPage, PaymentMethodsPage, AdminsPage, AdminRolesPage, PlatformSettingsPage, AdminAuditPage, SecurityEventsPage, AdminSupportPage, PlatformReportsPage])('denies an unauthorized administrator access to %s', Page => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><AdminContext.Provider value={{ me: { is_admin: true, permissions: [] }, can: () => false }}><Page /></AdminContext.Provider></QueryClientProvider>)
  expect(screen.getByText('Contact a platform administrator to review your permissions.')).toBeInTheDocument()
  expect(screen.queryByRole('form')).not.toBeInTheDocument()
  expect(client.isFetching()).toBe(0)
})
