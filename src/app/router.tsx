import { lazy, Suspense, type ComponentType } from 'react'
import { createBrowserRouter, Navigate, Outlet } from 'react-router'
import { PublicLayout } from '@/components/layout/public-layout'
import { FullPageSpinner, RequireAuth } from '@/features/common/guards'
import { NotFoundContent } from '@/features/common/not-found'

/** Route-level code splitting: each page is its own chunk. */
function page<T, K extends keyof T>(loader: () => Promise<T>, name: K) {
  const C = lazy(() => loader().then((m) => ({ default: m[name] as ComponentType })))
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <C />
    </Suspense>
  )
}

const marketing = () => import('@/features/marketing/content-pages')
const auth = () => import('@/features/auth/auth-pages')
const reports = () => import('@/features/reports/report-pages')

export const router = createBrowserRouter([
  {
    element: <PublicLayout />,
    children: [
      { index: true, element: page(() => import('@/features/marketing/home-page'), 'HomePage') },
      { path: 'features', element: page(marketing, 'FeaturesPage') },
      { path: 'solutions', element: page(marketing, 'SolutionsPage') },
      { path: 'industries', element: page(marketing, 'IndustriesPage') },
      { path: 'pricing', element: page(() => import('@/features/marketing/pricing-page'), 'PricingPage') },
      { path: 'about', element: page(marketing, 'AboutPage') },
      { path: 'contact', element: page(marketing, 'ContactPage') },
      { path: 'faq', element: page(marketing, 'FaqPage') },
      { path: 'help', element: page(marketing, 'HelpPage') },
      { path: 'privacy', element: page(marketing, 'PrivacyPage') },
      { path: 'terms', element: page(marketing, 'TermsPage') },
    ],
  },
  { path: 'login', element: page(auth, 'LoginPage') },
  { path: 'register', element: page(auth, 'RegisterPage') },
  { path: 'forgot-password', element: page(auth, 'ForgotPasswordPage') },
  { path: 'auth/reset-password', element: page(auth, 'ResetPasswordPage') },
  { path: 'auth/callback', element: page(auth, 'AuthCallbackPage') },
  { path: 'invite/:token', element: page(() => import('@/features/auth/accept-invitation-page'), 'AcceptInvitationPage') },
  {
    element: <RequireAuth><Outlet /></RequireAuth>,
    children: [
      { path: 'onboarding', element: page(() => import('@/features/onboarding/onboarding-page'), 'OnboardingPage') },
      {
        path: 'app',
        element: page(() => import('@/components/layout/app-layout'), 'AppLayout'),
        children: [
          { index: true, element: page(() => import('@/features/dashboard/dashboard-page'), 'DashboardPage') },
          {
            path: 'accounting',
            element: page(() => import('@/features/accounting/accounting-layout'), 'AccountingLayout'),
            children: [
              { index: true, element: <Navigate to="journals" replace /> },
              { path: 'journals', element: page(() => import('@/features/accounting/journal-list-page'), 'JournalListPage') },
              { path: 'journals/new', element: page(() => import('@/features/accounting/journal-editor-page'), 'JournalEditorPage') },
              { path: 'journals/:id', element: page(() => import('@/features/accounting/journal-detail-page'), 'JournalDetailPage') },
              { path: 'journals/:id/edit', element: page(() => import('@/features/accounting/journal-editor-page'), 'JournalEditorPage') },
              { path: 'accounts', element: page(() => import('@/features/accounting/chart-of-accounts-page'), 'ChartOfAccountsPage') },
              { path: 'periods', element: page(() => import('@/features/accounting/periods-page'), 'PeriodsPage') },
              { path: 'rates', element: page(() => import('@/features/accounting/rates-page'), 'ExchangeRatesPage') },
              { path: 'settings', element: page(() => import('@/features/accounting/accounting-settings-page'), 'AccountingSettingsPage') },
            ],
          },
          { path: 'reports', element: page(reports, 'ReportsHomePage') },
          { path: 'reports/trial-balance', element: page(reports, 'TrialBalancePage') },
          { path: 'reports/income-statement', element: page(reports, 'IncomeStatementPage') },
          { path: 'reports/balance-sheet', element: page(reports, 'BalanceSheetPage') },
          { path: 'reports/general-ledger', element: page(reports, 'GeneralLedgerPage') },
          { path: 'organization', element: page(() => import('@/features/organizations/organization-page'), 'OrganizationPage') },
          { path: 'audit', element: page(() => import('@/features/settings/audit-page'), 'AuditPage') },
          { path: 'settings', element: page(() => import('@/features/settings/settings-page'), 'SettingsPage') },
          { path: 'm/:module', element: page(() => import('@/features/common/planned-module-page'), 'PlannedModulePage') },
          { path: '*', element: <NotFoundContent /> },
        ],
      },
    ],
  },
  { path: '*', element: <NotFoundContent /> },
])
