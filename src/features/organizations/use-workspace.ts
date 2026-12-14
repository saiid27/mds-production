import { useCallback, useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/features/auth/auth-context'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { clearDrafts } from '@/lib/offline-drafts'
import {
  fetchBranches, fetchModules, fetchMyOrganizations, fetchMyPermissions, fetchOrganizationSettings, fetchProfile, updateProfile,
} from '@/services/organizations'
import type { Organization } from '@/types/domain'

export const qk = {
  profile: (userId: string) => ['profile', userId] as const,
  organizations: (userId: string) => ['organizations', userId] as const,
  org: (orgId: string) => ['org', orgId] as const,
  settings: (orgId: string) => ['org', orgId, 'settings'] as const,
  permissions: (orgId: string) => ['org', orgId, 'permissions'] as const,
  modules: (orgId: string) => ['org', orgId, 'modules'] as const,
  branches: (orgId: string) => ['org', orgId, 'branches'] as const,
}

export function useProfile() {
  const { user } = useAuth()
  return useQuery({ queryKey: qk.profile(user?.id ?? ''), queryFn: () => fetchProfile(user!.id), enabled: Boolean(user) })
}

export function useOrganizations() {
  const { user } = useAuth()
  return useQuery({ queryKey: qk.organizations(user?.id ?? ''), queryFn: fetchMyOrganizations, enabled: Boolean(user) })
}

/**
 * Resolves the active organisation: explicit selection on this device, then
 * the profile's last organisation, then the first membership.
 */
export function useCurrentOrganization() {
  const { user } = useAuth()
  const orgs = useOrganizations()
  const profile = useProfile()
  const selected = useWorkspaceStore((s) => (user ? s.orgByUser[user.id] : undefined))
  const setOrganization = useWorkspaceStore((s) => s.setOrganization)
  const queryClient = useQueryClient()

  const organization: Organization | null = useMemo(() => {
    const list = orgs.data ?? []
    return (
      list.find((o) => o.id === selected) ??
      list.find((o) => o.id === profile.data?.last_organization_id) ??
      list[0] ??
      null
    )
  }, [orgs.data, selected, profile.data?.last_organization_id])

  const switchOrganization = useCallback(
    async (orgId: string) => {
      if (!user) return
      setOrganization(user.id, orgId)
      // Drafts from other organisations never linger on the device.
      await clearDrafts(user.id, orgId)
      await updateProfile(user.id, { last_organization_id: orgId }).catch(() => undefined)
      await queryClient.invalidateQueries({ queryKey: qk.profile(user.id) })
    },
    [user, setOrganization, queryClient],
  )

  return {
    organization,
    organizations: orgs.data ?? [],
    isLoading: orgs.isLoading || profile.isLoading,
    error: orgs.error ?? profile.error,
    switchOrganization,
  }
}

export function useOrganizationSettings(orgId: string | undefined) {
  return useQuery({ queryKey: qk.settings(orgId ?? ''), queryFn: () => fetchOrganizationSettings(orgId!), enabled: Boolean(orgId) })
}

export function usePermissions(orgId: string | undefined) {
  const q = useQuery({ queryKey: qk.permissions(orgId ?? ''), queryFn: () => fetchMyPermissions(orgId!), enabled: Boolean(orgId) })
  const set = useMemo(() => new Set(q.data ?? []), [q.data])
  /** UI hint only — every action is re-authorised by the database. */
  const can = useCallback((permission: string) => set.has(permission), [set])
  return { ...q, can }
}

export function useModules(orgId: string | undefined) {
  const q = useQuery({ queryKey: qk.modules(orgId ?? ''), queryFn: () => fetchModules(orgId!), enabled: Boolean(orgId) })
  const isEnabled = useCallback((code: string) => Boolean(q.data?.[code]), [q.data])
  return { ...q, isEnabled }
}

export function useBranches(orgId: string | undefined) {
  return useQuery({ queryKey: qk.branches(orgId ?? ''), queryFn: () => fetchBranches(orgId!), enabled: Boolean(orgId) })
}

export function useCurrentBranch(orgId: string | undefined) {
  const branchId = useWorkspaceStore((s) => (orgId ? (s.branchByOrg[orgId] ?? null) : null))
  const setBranch = useWorkspaceStore((s) => s.setBranch)
  return {
    branchId,
    setBranchId: (id: string | null) => orgId && setBranch(orgId, id),
  }
}
