import { useState } from 'react'
import { Link, NavLink, Outlet } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Menu } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogTitle, SheetContent } from '@/components/ui/dialog'
import { useAuth } from '@/features/auth/auth-context'
import { cn } from '@/lib/utils'
import { Logo } from './logo'
import { LanguageSwitcher } from './language-switcher'
import { ThemeToggle } from './theme-toggle'

const LINKS = ['features', 'solutions', 'industries', 'pricing', 'about', 'contact'] as const

export function PublicLayout() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const [open, setOpen] = useState(false)
  const linkCls = ({ isActive }: { isActive: boolean }) =>
    cn('rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground', isActive && 'text-foreground')

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:start-2 focus:top-2 focus:z-50 focus:rounded focus:bg-card focus:p-2">
        {t('common:skip_to_content')}
      </a>
      <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-4 px-4 sm:px-6">
          <Link to="/" aria-label="MDS ERP">
            <Logo />
          </Link>
          <nav className="hidden flex-1 items-center justify-center gap-1 lg:flex" aria-label={t('marketing:nav.label')}>
            {LINKS.map((l) => (
              <NavLink key={l} to={`/${l}`} className={linkCls}>
                {t(`marketing:nav.${l}`)}
              </NavLink>
            ))}
          </nav>
          <div className="ms-auto flex items-center gap-1 lg:ms-0">
            <LanguageSwitcher compact />
            <ThemeToggle />
            {user ? (
              <Button asChild size="sm">
                <Link to="/app">{t('marketing:nav.open_app')}</Link>
              </Button>
            ) : (
              <>
                <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
                  <Link to="/login">{t('auth:login.title')}</Link>
                </Button>
                <Button asChild size="sm" variant="secondary" className="hidden sm:inline-flex">
                  <Link to="/register">{t('marketing:cta.start')}</Link>
                </Button>
              </>
            )}
            <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setOpen(true)} aria-label={t('app:topbar.open_menu')}>
              <Menu />
            </Button>
          </div>
        </div>
      </header>

      <Dialog open={open} onOpenChange={setOpen}>
        <SheetContent side="end" closeLabel={t('common:close')} className="p-4">
          <DialogTitle className="sr-only">{t('marketing:nav.label')}</DialogTitle>
          <div className="mb-6 mt-1"><Logo /></div>
          <nav className="flex flex-col gap-1">
            {LINKS.map((l) => (
              <NavLink key={l} to={`/${l}`} className={linkCls} onClick={() => setOpen(false)}>
                {t(`marketing:nav.${l}`)}
              </NavLink>
            ))}
            <NavLink to="/faq" className={linkCls} onClick={() => setOpen(false)}>{t('marketing:nav.faq')}</NavLink>
            <div className="mt-4 flex flex-col gap-2">
              <Button asChild variant="outline"><Link to="/login" onClick={() => setOpen(false)}>{t('auth:login.title')}</Link></Button>
              <Button asChild variant="secondary"><Link to="/register" onClick={() => setOpen(false)}>{t('marketing:cta.start')}</Link></Button>
            </div>
          </nav>
        </SheetContent>
      </Dialog>

      <main id="main" className="flex-1">
        <Outlet />
      </main>

      <footer className="border-t bg-navy text-slate-300">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:px-6 md:grid-cols-4">
          <div className="space-y-3">
            <Logo inverted />
            <p className="text-sm text-slate-400">{t('common:slogan')}</p>
          </div>
          {(['product', 'company', 'legal'] as const).map((col) => (
            <div key={col}>
              <p className="mb-3 text-sm font-semibold text-white">{t(`marketing:footer.${col}`)}</p>
              <ul className="space-y-2 text-sm">
                {(
                  {
                    product: ['features', 'solutions', 'industries', 'pricing'],
                    company: ['about', 'contact', 'faq', 'help'],
                    legal: ['privacy', 'terms'],
                  } as const
                )[col].map((l) => (
                  <li key={l}>
                    <Link to={`/${l}`} className="hover:text-white">{t(`marketing:nav.${l}`)}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="border-t border-white/10 py-4 text-center text-xs text-slate-400">
          © {new Date().getFullYear()} MDS ERP Production · {t('marketing:footer.rights')}
        </div>
      </footer>
    </div>
  )
}
