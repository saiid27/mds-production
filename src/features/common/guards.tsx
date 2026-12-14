import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ShieldAlert } from 'lucide-react'
import { useAuth } from '@/features/auth/auth-context'
import { useWorkspace } from '@/features/organizations/workspace-context'
import { EmptyState } from '@/components/ui/states'
import { Spinner } from '@/components/ui/misc'
import { isBackendConfigured } from '@/lib/env'
import { BackendNotConfigured } from './backend-not-configured'

export function FullPageSpinner() {
  const { t } = useTranslation()
  return (
    <div className="flex min-h-dvh items-center justify-center">
      <Spinner label={t('common:loading')} />
    </div>
  )
}

/** Requires an authenticated Supabase session. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (!isBackendConfigured) return <BackendNotConfigured />
  if (loading) return <FullPageSpinner />
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />
  return <>{children}</>
}

/**
 * Hides a page when the user lacks a permission. This is a UX convenience;
 * the authoritative check happens in PostgreSQL (RLS / SECURITY DEFINER).
 */
export function RequirePermission({ permission, children }: { permission: string; children: ReactNode }) {
  const { can } = useWorkspace()
  const { t } = useTranslation()
  if (!can(permission)) {
    return <EmptyState icon={ShieldAlert} title={t('common:forbidden_title')} description={t('common:forbidden_description')} />
  }
  return <>{children}</>
}
