import { useState } from 'react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  BarChart3, CreditCard, FileClock, Gauge, KeyRound, LifeBuoy, LogOut, Menu, Package, Settings, ShieldAlert, Store, UserCog, Users, Wallet,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogTitle, SheetContent } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/states'
import { LanguageSwitcher } from '@/components/layout/language-switcher'
import { ThemeToggle } from '@/components/layout/theme-toggle'
import { LogoMark } from '@/components/layout/logo'
import { FullPageSpinner } from '@/features/common/guards'
import { useAuth } from '@/features/auth/auth-context'
import { fetchAdminMe, type PlatformPermission } from '@/services/admin'
import { cn } from '@/lib/utils'
import { AdminContext } from './admin-context'
import { MfaGate } from './mfa-gate'

interface AdminNavItem { key: string; path: string; icon: LucideIcon; permission: PlatformPermission }
const ADMIN_NAV: AdminNavItem[] = [
  { key: 'overview', path: '/admin', icon: Gauge, permission: 'platform.dashboard.view' },
  { key: 'merchants', path: '/admin/merchants', icon: Store, permission: 'platform.merchants.view' },
  { key: 'payments', path: '/admin/payments', icon: Wallet, permission: 'platform.payments.view' },
  { key: 'plans', path: '/admin/plans', icon: Package, permission: 'platform.plans.manage' },
  { key: 'payment_methods', path: '/admin/payment-methods', icon: CreditCard, permission: 'platform.payment_methods.manage' },
  { key: 'support', path: '/admin/support', icon: LifeBuoy, permission: 'platform.support.manage' },
  { key: 'reports', path: '/admin/reports', icon: BarChart3, permission: 'platform.reports.view' },
  { key: 'audit', path: '/admin/audit', icon: FileClock, permission: 'platform.audit.view' },
  { key: 'security', path: '/admin/security', icon: ShieldAlert, permission: 'platform.security.view' },
  { key: 'admins', path: '/admin/admins', icon: Users, permission: 'platform.admins.manage' },
  { key: 'roles', path: '/admin/roles', icon: KeyRound, permission: 'platform.roles.manage' },
  { key: 'settings', path: '/admin/settings', icon: Settings, permission: 'platform.settings.manage' },
]

function AdminNav({ can, onNavigate }: { can: (p: PlatformPermission) => boolean; onNavigate?: () => void }) {
  const { t } = useTranslation()
  return (
    <nav aria-label={t('admin:nav.label')} className="flex-1 space-y-0.5 overflow-y-auto px-2 py-3">
      {ADMIN_NAV.filter((i) => can(i.permission)).map((item) => (
        <NavLink
          key={item.key}
          to={item.path}
          end={item.path === '/admin'}
          onClick={onNavigate}
          className={({ isActive }) => cn('flex h-9 items-center gap-3 rounded-md px-3 text-sm text-sidebar-foreground hover:bg-sidebar-active/70 hover:text-white', isActive && 'bg-sidebar-active font-medium text-sidebar-active-foreground')}
        >
          <item.icon className="size-4 shrink-0" aria-hidden /> {t(`admin:nav.${item.key}`)}
        </NavLink>
      ))}
    </nav>
  )
}

/**
 * Platform administration shell. Separate from the merchant workspace: it
 * never loads organisation data, and every request is authorised in the
 * database by platform role, permission and MFA (aal2).
 */
export function AdminLayout() {
  const { t } = useTranslation()
  const { signOut } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const me = useQuery({ queryKey: ['admin', 'me'], queryFn: fetchAdminMe, staleTime: 60_000 })

  if (me.isLoading) return <FullPageSpinner />
  if (!me.data?.is_admin) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-4">
        <EmptyState icon={ShieldAlert} title={t('admin:forbidden_title')} description={t('admin:forbidden_text')} action={<Button asChild><Link to="/app">{t('admin:back_to_app')}</Link></Button>} />
      </div>
    )
  }
  if (!me.data.mfa_satisfied) {
    return <MfaGate onVerified={() => void queryClient.invalidateQueries({ queryKey: ['admin'] })} />
  }
  const perms = new Set(me.data.permissions ?? [])
  const can = (p: PlatformPermission) => perms.has(p)
  const sidebar = (onNavigate?: () => void) => (
    <>
      <div className="flex h-14 items-center gap-2 border-b border-white/10 px-4 text-white">
        <LogoMark className="size-7" />
        <span className="text-sm font-semibold">{t('admin:title')}</span>
      </div>
      <AdminNav can={can} onNavigate={onNavigate} />
      <div className="border-t border-white/10 p-3 text-xs text-sidebar-foreground/70">
        <UserCog className="me-1 inline size-3.5" /> {me.data!.role_name}
      </div>
    </>
  )
  return (
    <AdminContext.Provider value={{ me: me.data, can }}>
      <div className="flex min-h-dvh bg-background">
        <aside className="hidden w-60 shrink-0 flex-col bg-sidebar lg:flex">{sidebar()}</aside>
        <Dialog open={open} onOpenChange={setOpen}>
          <SheetContent className="bg-sidebar" closeLabel={t('common:close')}>
            <DialogTitle className="sr-only">{t('admin:nav.label')}</DialogTitle>
            {sidebar(() => setOpen(false))}
          </SheetContent>
        </Dialog>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-card/95 px-3 backdrop-blur sm:px-5">
            <Button variant="ghost" size="icon" className="lg:hidden" aria-label={t('app:nav.open_menu')} onClick={() => setOpen(true)}><Menu /></Button>
            <span className="rounded bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive">{t('admin:environment')}</span>
            <div className="ms-auto flex items-center gap-1">
              <Button asChild variant="ghost" size="sm"><Link to="/app">{t('admin:back_to_app')}</Link></Button>
              <LanguageSwitcher compact />
              <ThemeToggle />
              <Button variant="ghost" size="icon" aria-label={t('auth:logout')} onClick={() => void signOut().then(() => navigate('/login'))}><LogOut /></Button>
            </div>
          </header>
          <main className="mx-auto w-full max-w-[1400px] flex-1 p-3 sm:p-5 lg:p-6"><Outlet /></main>
        </div>
      </div>
    </AdminContext.Provider>
  )
}

/** Shown inside a page when the admin's role lacks the permission. */
export function AdminForbidden() {
  const { t } = useTranslation()
  return <EmptyState icon={ShieldAlert} title={t('admin:no_permission_title')} description={t('admin:no_permission_text')} />
}
