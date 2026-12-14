import { AdminLandingGuard } from '@/features/auth/admin-landing-guard'
import { useEffect, useMemo, useState } from 'react'
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ChevronRight, LogOut, Menu, PanelLeft, Plus, Search, User } from 'lucide-react'
import { Dialog, DialogTitle, SheetContent } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/misc'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ErrorState } from '@/components/ui/states'
import { useAuth } from '@/features/auth/auth-context'
import {
  useCurrentBranch, useCurrentOrganization, useModules, usePermissions, useProfile,
} from '@/features/organizations/use-workspace'
import { WorkspaceContext } from '@/features/organizations/workspace-context'
import { FullPageSpinner } from '@/features/common/guards'
import { useBillingOverview } from '@/features/billing/use-billing'
import { SubscriptionBanner } from '@/features/billing/subscription-banner'
import { SubscriptionRequired } from '@/features/billing/subscription-required'
import { hasAccess } from '@/services/billing'
import { isAllowedWhileRestricted } from '@/app/navigation'
import { useUiStore } from '@/stores/ui-store'
import { errorMessage } from '@/lib/errors'
import { formatPhone } from '@/lib/phone'
import { updateProfile } from '@/services/organizations'
import { AppSidebar, SidebarNav } from './app-sidebar'
import { BranchSwitcher, OrganizationSwitcher } from './org-switcher'
import { CommandPalette } from './command-palette'
import { ConnectionStatus } from './connection-status'
import { LanguageSwitcher } from './language-switcher'
import { ThemeToggle } from './theme-toggle'
import { Logo } from './logo'

function Breadcrumbs() {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const parts = pathname.replace(/^\/app\/?/, '').split('/').filter(Boolean)
  if (parts.length === 0) return null
  const crumbs = parts.map((p, i) => ({ path: '/app/' + parts.slice(0, i + 1).join('/'), label: t(`app:crumbs.${p}`, { defaultValue: '' }) }))
  return (
    <nav aria-label={t('app:crumbs.label')} className="no-print mb-3 flex items-center gap-1 text-xs text-muted-foreground">
      <Link to="/app" className="hover:text-foreground">{t('app:nav.items.dashboard')}</Link>
      {crumbs.filter((c) => c.label).map((c) => (
        <span key={c.path} className="flex items-center gap-1">
          <ChevronRight className="size-3 rtl:rotate-180" aria-hidden />
          <Link to={c.path} className="hover:text-foreground">{c.label}</Link>
        </span>
      ))}
    </nav>
  )
}

function UserMenu() {
  const { t, i18n } = useTranslation()
  const { user, signOut } = useAuth()
  const profile = useProfile()
  const navigate = useNavigate()
  const contact = user?.email || formatPhone(user?.phone)
  const name = profile.data?.full_name || contact || ''
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={t('app:topbar.account')}>
          <span className="flex size-7 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-secondary-foreground">
            {name.slice(0, 1).toUpperCase() || <User className="size-4" />}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="truncate font-normal">
          <span className="block truncate font-semibold text-foreground">{name}</span>
          <span className="block truncate" dir="ltr">{contact}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate('/app/settings')}>
          <User /> {t('app:topbar.profile')}
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            void signOut().then(() => navigate('/login'))
          }}
        >
          <LogOut className="rtl:rotate-180" /> {t('auth:logout')}
        </DropdownMenuItem>
        <span className="sr-only">{i18n.language}</span>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * Authenticated ERP workspace. Resolves the active organisation (or sends the
 * user to onboarding), loads permissions/modules, and renders the shell.
 */
export function AppLayout() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const { organization, isLoading, error } = useCurrentOrganization()
  const permissions = usePermissions(organization?.id)
  const modules = useModules(organization?.id)
  const { branchId } = useCurrentBranch(organization?.id)
  const billing = useBillingOverview(organization?.id)
  const { pathname } = useLocation()
  const collapsed = useUiStore((s) => s.sidebarCollapsed)
  const toggleSidebar = useUiStore((s) => s.toggleSidebar)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const navigate = useNavigate()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((o) => !o)
      }
      if (e.altKey && e.key.toLowerCase() === 'n' && permissions.can('accounting.journal.create')) {
        e.preventDefault()
        navigate('/app/accounting/journals/new')
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'b') {
        e.preventDefault()
        toggleSidebar()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [navigate, permissions, toggleSidebar])

  const ctx = useMemo(
    () => (organization ? { organization, branchId, can: permissions.can, isModuleEnabled: modules.isEnabled } : null),
    [organization, branchId, permissions.can, modules.isEnabled],
  )

  if (isLoading) return <FullPageSpinner />
  if (error)
    return (
      <div className="p-6">
        <ErrorState title={t('common:error_title')} message={errorMessage(error, t)} onRetry={() => window.location.reload()} retryLabel={t('common:retry')} />
      </div>
    )
  if (!organization || !ctx) return <AdminLandingGuard><Navigate to="/onboarding" replace /></AdminLandingGuard>
  if (permissions.isLoading || modules.isLoading || billing.isLoading) return <FullPageSpinner />
  // UX gate only; if the state cannot be loaded the database still enforces access.
  const restricted = billing.data ? !hasAccess(billing.data.state) : false

  const persistLanguage = (lang: string) => {
    if (user) void updateProfile(user.id, { preferred_language: lang as 'ar' | 'fr' | 'en' }).catch(() => undefined)
  }

  return (
    <WorkspaceContext.Provider value={ctx}>
      <div className="flex min-h-dvh">
        <AppSidebar collapsed={collapsed} />
        <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetContent className="bg-sidebar" closeLabel={t('common:close')}>
            <DialogTitle className="sr-only">{t('app:nav.main')}</DialogTitle>
            <div className="flex h-14 items-center border-b border-white/10 px-4">
              <Logo inverted />
            </div>
            <SidebarNav onNavigate={() => setMobileOpen(false)} />
          </SheetContent>
        </Dialog>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-card/95 px-3 backdrop-blur sm:px-4">
            <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobileOpen(true)} aria-label={t('app:topbar.open_menu')}>
              <Menu />
            </Button>
            <Button variant="ghost" size="icon" className="hidden lg:inline-flex" onClick={toggleSidebar} aria-label={t('app:topbar.toggle_sidebar')}>
              <PanelLeft className="rtl:rotate-180" />
            </Button>
            <div className="hidden sm:block">
              <OrganizationSwitcher />
            </div>
            <BranchSwitcher />
            <div className="flex-1" />
            <Button variant="outline" size="sm" className="hidden w-56 justify-start text-muted-foreground md:inline-flex" onClick={() => setPaletteOpen(true)}>
              <Search />
              <span className="flex-1 text-start">{t('app:search.button')}</span>
              <Kbd>Ctrl K</Kbd>
            </Button>
            <Button variant="ghost" size="icon" className="md:hidden" onClick={() => setPaletteOpen(true)} aria-label={t('app:search.button')}>
              <Search />
            </Button>
            {permissions.can('accounting.journal.create') && (
              <Button size="sm" variant="secondary" className="hidden sm:inline-flex" onClick={() => navigate('/app/accounting/journals/new')}>
                <Plus /> {t('app:quick.new_journal_short')}
              </Button>
            )}
            <ConnectionStatus />
            <LanguageSwitcher compact onChange={persistLanguage} />
            <ThemeToggle />
            <UserMenu />
          </header>
          <div className="border-b bg-card px-3 py-2 sm:hidden">
            <OrganizationSwitcher />
          </div>
          {organization.is_demo && (
            <div className="bg-warning/15 px-4 py-1.5 text-center text-xs font-medium text-amber-800 dark:text-warning">{t('app:demo_banner')}</div>
          )}
          {billing.data && <SubscriptionBanner billing={billing.data} />}
          <main className="mx-auto w-full max-w-[1400px] flex-1 p-3 sm:p-5 lg:p-6">
            <Breadcrumbs />
            {restricted && billing.data && !isAllowedWhileRestricted(pathname) ? <SubscriptionRequired billing={billing.data} /> : <Outlet />}
          </main>
        </div>
      </div>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </WorkspaceContext.Provider>
  )
}
