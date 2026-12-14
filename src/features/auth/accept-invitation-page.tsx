import { useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Alert } from '@/components/ui/states'
import { acceptInvitation, getInvitation } from '@/services/organizations'
import { errorMessage } from '@/lib/errors'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { FullPageSpinner } from '@/features/common/guards'
import { AuthShell } from './auth-shell'
import { useAuth } from './auth-context'

export function AcceptInvitationPage() {
  const { token = '' } = useParams()
  const { t } = useTranslation()
  const { user, loading } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const setOrganization = useWorkspaceStore((s) => s.setOrganization)
  const [done, setDone] = useState(false)
  const invitation = useQuery({ queryKey: ['invitation', token], queryFn: () => getInvitation(token), enabled: Boolean(user), retry: false })
  const accept = useMutation({
    mutationFn: () => acceptInvitation(token),
    onSuccess: async (orgId) => {
      if (user) setOrganization(user.id, orgId)
      await queryClient.invalidateQueries()
      setDone(true)
      navigate('/app', { replace: true })
    },
  })

  if (loading) return <FullPageSpinner />
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(`/invite/${token}`)}`} replace />

  return (
    <AuthShell title={t('auth:invite.title')}>
      {invitation.isLoading && <FullPageSpinner />}
      {invitation.error && <Alert variant="error">{errorMessage(invitation.error, t)}</Alert>}
      {invitation.data && !done && (
        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-lg border bg-card p-4">
            <Users className="size-8 text-secondary" />
            <div>
              <p className="font-semibold">{invitation.data.organization_name}</p>
              <p className="text-sm text-muted-foreground">
                {t('auth:invite.role', { role: t(`app:roles.${invitation.data.role_key}`, { defaultValue: invitation.data.role_name }) })}
              </p>
            </div>
          </div>
          {accept.error && <Alert variant="error">{errorMessage(accept.error, t)}</Alert>}
          <Button className="w-full" loading={accept.isPending} onClick={() => accept.mutate()}>{t('auth:invite.accept')}</Button>
        </div>
      )}
      <p className="mt-4 text-center text-sm"><Link to="/app" className="underline">{t('common:back_home')}</Link></p>
    </AuthShell>
  )
}
