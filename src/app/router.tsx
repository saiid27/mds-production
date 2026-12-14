import { AdminLandingGuard } from '@/features/auth/admin-landing-guard'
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
const billing = () => import('@/features/billing/billing-page')
const adminMerchants = () => import('@/features/admin/admin-merchants-page')
const adminPayments = () => import('@/features/admin/admin-payments-page')
const adminCatalog = () => import('@/features/admin/admin-catalog-pages')
const adminAccess = () => import('@/features/admin/admin-access-pages')
const adminAudit = () => import('@/features/admin/admin-audit-page')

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
  { path: 'login/email', element: page(auth, 'EmailLoginPage') },
  { path: 'register', element: page(auth, 'RegisterPage') },
  { path: 'verify-phone', element: page(auth, 'VerifyPhonePage') },
  { path: 'forgot-password', element: page(auth, 'ForgotPasswordPage') },
  { path: 'forgot-password/email', element: page(auth, 'EmailForgotPasswordPage') },
  { path: 'auth/reset-password', element: page(auth, 'ResetPasswordPage') },
  { path: 'auth/callback', element: page(auth, 'AuthCallbackPage') },
  { path: 'invite/:token', element: page(() => import('@/features/auth/accept-invitation-page'), 'AcceptInvitationPage') },
  {
    element: <RequireAuth><Outlet /></RequireAuth>,
    children: [
      { path: 'onboarding', element: <AdminLandingGuard>{page(() => import('@/features/onboarding/onboarding-page'), 'OnboardingPage')}</AdminLandingGuard> },
      {
        path: 'app',
        element: page(() => import('@/components/layout/app-layout'), 'AppLayout'),
        children: [
          { index: true, element: <AdminLandingGuard>{page(() => import('@/features/dashboard/dashboard-page'), 'DashboardPage')}</AdminLandingGuard> },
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
          { path: 'settings/printers', element: page(() => import('@/features/printing/printers-page'), 'PrintersPage') },
          { path: 'billing', element: page(billing, 'BillingPage') },
          { path: 'billing/pay', element: page(() => import('@/features/billing/payment-page'), 'PaymentPage') },
          { path: 'support', element: page(() => import('@/features/billing/support-page'), 'SupportPage') },
          { path: 'm/:module', element: page(() => import('@/features/common/planned-module-page'), 'PlannedModulePage') },
          { path: '*', element: <NotFoundContent /> },
        ],
      },
      // Platform administration: a separate application, authorised by
      // platform roles + MFA in the database (never by this route alone).
      {
        path: 'admin',
        element: page(() => import('@/features/admin/admin-layout'), 'AdminLayout'),
        children: [
          { index: true, element: page(() => import('@/features/admin/admin-dashboard-page'), 'AdminDashboardPage') },
          { path: 'merchants', element: page(adminMerchants, 'MerchantsPage') },
          { path: 'merchants/:orgId', element: page(adminMerchants, 'MerchantDetailPage') },
          { path: 'payments', element: page(adminPayments, 'PaymentsPage') },
          { path: 'payments/:id', element: page(adminPayments, 'PaymentDetailPage') },
          { path: 'plans', element: page(adminCatalog, 'PlansPage') },
          { path: 'payment-methods', element: page(adminCatalog, 'PaymentMethodsPage') },
          { path: 'support', element: page(() => import('@/features/admin/admin-support-page'), 'AdminSupportPage') },
          { path: 'reports', element: page(() => import('@/features/admin/admin-reports-page'), 'PlatformReportsPage') },
          { path: 'audit', element: page(adminAudit, 'AdminAuditPage') },
          { path: 'security', element: page(adminAudit, 'SecurityEventsPage') },
          { path: 'admins', element: page(adminAccess, 'AdminsPage') },
          { path: 'roles', element: page(adminAccess, 'AdminRolesPage') },
          { path: 'settings', element: page(adminAccess, 'PlatformSettingsPage') },
          { path: '*', element: <NotFoundContent /> },
        ],
      },
    ],
  },
  { path: '*', element: <NotFoundContent /> },
])
