import { act, useState } from 'react'
import { MemoryRouter } from 'react-router'
import { fireEvent, render, screen } from '@testing-library/react'
import i18n from '@/i18n'
import { MoneyInput } from '@/components/forms/money-input'
import { RequirePermission } from '@/features/common/guards'
import { WorkspaceContext, type WorkspaceContextValue } from '@/features/organizations/workspace-context'
import { JournalStatusBadge } from '@/features/accounting/status-badge'
import { PricingCards } from '@/features/marketing/pricing-page'
import type { Organization } from '@/types/domain'

const org = { id: 'o1', name: 'Test SARL', base_currency: 'MRU' } as Organization
const workspace = (perms: string[]): WorkspaceContextValue => ({
  organization: org,
  branchId: null,
  can: (p) => perms.includes(p),
  isModuleEnabled: () => true,
})

beforeEach(async () => {
  await act(() => i18n.changeLanguage('en'))
})

describe('language and direction', () => {
  it('switches <html> to RTL for Arabic and back', async () => {
    await act(() => i18n.changeLanguage('ar'))
    expect(document.documentElement.dir).toBe('rtl')
    expect(document.documentElement.lang).toBe('ar')
    await act(() => i18n.changeLanguage('fr'))
    expect(document.documentElement.dir).toBe('ltr')
  })
})

describe('RequirePermission', () => {
  it('hides content without the permission', () => {
    render(
      <WorkspaceContext.Provider value={workspace([])}>
        <RequirePermission permission="reports.view"><p>secret report</p></RequirePermission>
      </WorkspaceContext.Provider>,
    )
    expect(screen.queryByText('secret report')).not.toBeInTheDocument()
    expect(screen.getByText('Access restricted')).toBeInTheDocument()
  })

  it('renders content with the permission', () => {
    render(
      <WorkspaceContext.Provider value={workspace(['reports.view'])}>
        <RequirePermission permission="reports.view"><p>secret report</p></RequirePermission>
      </WorkspaceContext.Provider>,
    )
    expect(screen.getByText('secret report')).toBeInTheDocument()
  })
})

describe('MoneyInput', () => {
  function Harness({ currency = 'MRU', initial = '' }: { currency?: string; initial?: string }) {
    const [v, setV] = useState(initial)
    return <MoneyInput aria-label="amount" currency={currency} value={v} onValueChange={setV} />
  }

  it('normalises to the currency precision on blur', () => {
    render(<Harness />)
    const input = screen.getByLabelText('amount')
    fireEvent.change(input, { target: { value: '1 234,5' } })
    fireEvent.blur(input)
    expect(input).toHaveValue('1234.50')
  })

  it('accepts Arabic-Indic digits', () => {
    render(<Harness />)
    const input = screen.getByLabelText('amount')
    fireEvent.change(input, { target: { value: '١٢٫٥' } })
    fireEvent.blur(input)
    expect(input).toHaveValue('12.50')
  })

  it('leaves over-precise input untouched for the validator to flag', () => {
    render(<Harness currency="XOF" />)
    const input = screen.getByLabelText('amount')
    fireEvent.change(input, { target: { value: '10.5' } })
    fireEvent.blur(input)
    expect(input).toHaveValue('10.5')
  })
})

describe('translated components', () => {
  it('renders journal status badges', async () => {
    await act(() => i18n.changeLanguage('fr'))
    render(<JournalStatusBadge status="posted" reversed />)
    expect(screen.getByText('Comptabilisée')).toBeInTheDocument()
    expect(screen.getByText('Contrepassée')).toBeInTheDocument()
  })

  it('renders the four provisional pricing plans in Arabic', async () => {
    await act(() => i18n.changeLanguage('ar'))
    render(<MemoryRouter><PricingCards /></MemoryRouter>)
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(4)
    expect(screen.getAllByRole('link', { name: 'إنشاء حساب' })).toHaveLength(4)
  })
})
