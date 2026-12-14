import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fetchAccounts, fetchCostCenters, fetchCurrencies, fetchFiscalYears } from '@/services/accounting'
import { fetchMembers } from '@/services/organizations'

export const accountingKeys = {
  accounts: (orgId: string) => ['org', orgId, 'accounts'] as const,
  costCenters: (orgId: string) => ['org', orgId, 'cost-centers'] as const,
  journals: (orgId: string) => ['org', orgId, 'journals'] as const,
  journal: (orgId: string, id: string) => ['org', orgId, 'journals', id] as const,
  fiscalYears: (orgId: string) => ['org', orgId, 'fiscal-years'] as const,
  rates: (orgId: string) => ['org', orgId, 'rates'] as const,
  members: (orgId: string) => ['org', orgId, 'members'] as const,
}

export function useAccounts(orgId: string) {
  return useQuery({ queryKey: accountingKeys.accounts(orgId), queryFn: () => fetchAccounts(orgId) })
}

export function useCostCenters(orgId: string) {
  return useQuery({ queryKey: accountingKeys.costCenters(orgId), queryFn: () => fetchCostCenters(orgId) })
}

export function useCurrencies() {
  return useQuery({ queryKey: ['currencies'], queryFn: fetchCurrencies, staleTime: Infinity })
}

export function useFiscalYears(orgId: string) {
  return useQuery({ queryKey: accountingKeys.fiscalYears(orgId), queryFn: () => fetchFiscalYears(orgId) })
}

/** user_id → display name, for "created by / approved by" labels. */
export function useMemberNames(orgId: string) {
  const q = useQuery({ queryKey: accountingKeys.members(orgId), queryFn: () => fetchMembers(orgId) })
  return useMemo(() => {
    const map = new Map<string, string>()
    for (const m of q.data ?? []) map.set(m.user_id, m.full_name || m.phone || m.email || '—')
    return map
  }, [q.data])
}
