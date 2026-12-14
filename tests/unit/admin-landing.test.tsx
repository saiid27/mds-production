import { act } from 'react'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { User } from '@supabase/supabase-js'
import { vi } from 'vitest'
import i18n from '@/i18n'
import { AuthContext } from '@/features/auth/auth-context'
import { AdminLandingGuard, PostLoginRedirect } from '@/features/auth/admin-landing-guard'
import { fetchAdminMe } from '@/services/admin'
vi.mock('@/services/admin', async importOriginal => ({ ...await importOriginal<typeof import('@/services/admin')>(), fetchAdminMe: vi.fn() }))
beforeEach(async () => {
  vi.mocked(fetchAdminMe).mockReset()
  await act(() => i18n.changeLanguage('en'))
})
function renderRoute({ path = '/login', target = '/app', user = { id: 'account-one' } as User }: { path?: string; target?: string; user?: User | null } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<AuthContext.Provider value={{ user, session: null, loading: false, signOut: vi.fn() }}><QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/login" element={user ? <PostLoginRedirect to={target} /> : <p>Login form</p>} />
    <Route path="/admin" element={<p>Administration dashboard</p>} />
    <Route path="/app" element={<p>Merchant dashboard</p>} />
    <Route path="/onboarding" element={<AdminLandingGuard><p>Merchant setup</p></AdminLandingGuard>} />
    <Route path="/invite/token" element={<p>Accept invitation</p>} />
  </Routes></MemoryRouter></QueryClientProvider></AuthContext.Provider>)
}
it('default login sends an administrator to administration without displaying onboarding', async () => {
  vi.mocked(fetchAdminMe).mockResolvedValue({ is_admin: true })
  renderRoute()
  expect(screen.queryByText('Merchant setup')).not.toBeInTheDocument()
  expect(await screen.findByText('Administration dashboard')).toBeInTheDocument()
})
it('direct onboarding access also redirects an administrator', async () => {
  vi.mocked(fetchAdminMe).mockResolvedValue({ is_admin: true })
  renderRoute({ path: '/onboarding' })
  expect(screen.queryByText('Merchant setup')).not.toBeInTheDocument()
  expect(await screen.findByText('Administration dashboard')).toBeInTheDocument()
})
it('ordinary merchants can still set up their organization', async () => {
  vi.mocked(fetchAdminMe).mockResolvedValue({ is_admin: false })
  renderRoute({ path: '/onboarding' })
  expect(await screen.findByText('Merchant setup')).toBeInTheDocument()
  expect(screen.queryByText('Administration dashboard')).not.toBeInTheDocument()
})
it('ordinary merchants retain their default workspace destination', async () => {
  vi.mocked(fetchAdminMe).mockResolvedValue({ is_admin: false })
  renderRoute()
  expect(await screen.findByText('Merchant dashboard')).toBeInTheDocument()
})
it('preserves an explicit invitation destination', async () => {
  renderRoute({ target: '/invite/token' })
  expect(await screen.findByText('Accept invitation')).toBeInTheDocument()
  expect(fetchAdminMe).not.toHaveBeenCalled()
})
it('does not assume merchant status when the role request fails', async () => {
  vi.mocked(fetchAdminMe).mockRejectedValue(new Error('network failure'))
  renderRoute({ path: '/onboarding' })
  expect(await screen.findByRole('button', { name: i18n.t('common:retry') })).toBeInTheDocument()
  expect(screen.queryByText('Merchant setup')).not.toBeInTheDocument()
})
it('requires login before displaying organization setup', async () => {
  renderRoute({ path: '/onboarding', user: null })
  expect(await screen.findByText('Login form')).toBeInTheDocument()
  expect(fetchAdminMe).not.toHaveBeenCalled()
})
