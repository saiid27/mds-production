import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { ServerCog } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Logo } from '@/components/layout/logo'

/** Shown instead of any fake/offline auth when Supabase is not configured. */
export function BackendNotConfigured() {
  const { t } = useTranslation()
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
      <Logo />
      <div className="mt-4 flex size-12 items-center justify-center rounded-full bg-warning/15 text-warning">
        <ServerCog className="size-6" aria-hidden />
      </div>
      <h1 className="text-xl font-semibold">{t('common:backend_missing_title')}</h1>
      <p className="max-w-lg text-sm text-muted-foreground">{t('common:backend_missing_description')}</p>
      <code className="rounded bg-muted px-3 py-2 text-xs" dir="ltr">VITE_SUPABASE_URL · VITE_SUPABASE_PUBLISHABLE_KEY</code>
      <Button asChild variant="outline">
        <Link to="/">{t('common:back_home')}</Link>
      </Button>
    </div>
  )
}
