import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Logo } from '@/components/layout/logo'
import { LanguageSwitcher } from '@/components/layout/language-switcher'
import { ThemeToggle } from '@/components/layout/theme-toggle'
import { isBackendConfigured } from '@/lib/env'
import { BackendNotConfigured } from '@/features/common/backend-not-configured'

export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  const { t } = useTranslation()
  if (!isBackendConfigured) return <BackendNotConfigured />
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-navy p-10 text-white lg:flex">
        <Link to="/"><Logo inverted /></Link>
        <div>
          <p className="text-3xl font-bold leading-snug">{t('common:slogan')}</p>
          <p className="mt-3 max-w-md text-slate-300">{t('auth:side_text')}</p>
        </div>
        <p className="text-xs text-slate-400">MDS ERP Production</p>
      </div>
      <div className="flex flex-col">
        <div className="flex items-center justify-between p-4">
          <Link to="/" className="lg:invisible"><Logo /></Link>
          <div className="flex gap-1">
            <LanguageSwitcher compact />
            <ThemeToggle />
          </div>
        </div>
        <div className="flex flex-1 items-center justify-center px-4 pb-10">
          <div className="w-full max-w-md">
            <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
            {subtitle && <p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p>}
            <div className="mt-6">{children}</div>
            {footer && <div className="mt-6 text-center text-sm text-muted-foreground">{footer}</div>}
          </div>
        </div>
      </div>
    </div>
  )
}
