import type { ReactNode } from 'react'
import { Navigate } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { fetchAdminMe } from '@/services/admin'
import { ErrorState } from '@/components/ui/states'
import { FullPageSpinner } from '@/features/common/guards'
import { errorMessage } from '@/lib/errors'
import { useAuth } from './auth-context'
import { safeNext } from './safe-next'

/** Route choice only; administrative APIs still authorize every operation. */
export function AdminLandingGuard({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  const { t } = useTranslation()
  const admin = useQuery({ queryKey: ['admin', 'me', user?.id], queryFn: fetchAdminMe, enabled: Boolean(user), staleTime: 60_000 })
  if (loading || (user && admin.isPending)) return <FullPageSpinner />
  if (!user) return <Navigate to="/login" replace />
  if (admin.error) return <ErrorState title={t('common:error_title')} message={errorMessage(admin.error, t)} onRetry={() => void admin.refetch()} retryLabel={t('common:retry')} />
  if (admin.data?.is_admin) return <Navigate to="/admin" replace />
  return <>{children}</>
}

/** Keep explicit invitation and other safe destinations intact. */
export function PostLoginRedirect({ to }: { to?: string }) {
  const target = safeNext(to)
  const redirect = <Navigate to={target} replace />
  return target === '/app' || target === '/onboarding' ? <AdminLandingGuard>{redirect}</AdminLandingGuard> : redirect
}
