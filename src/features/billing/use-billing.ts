import { useQuery } from '@tanstack/react-query'
import {
  fetchBillingOverview, fetchNotifications, fetchPaymentMethods, fetchPaymentRequests, fetchPlans, fetchReceipts, fetchTickets,
} from '@/services/billing'

export const billingKeys = {
  overview: (orgId: string) => ['org', orgId, 'billing'] as const,
  requests: (orgId: string) => ['org', orgId, 'billing', 'requests'] as const,
  receipts: (orgId: string) => ['org', orgId, 'billing', 'receipts'] as const,
  notifications: (orgId: string) => ['org', orgId, 'billing', 'notifications'] as const,
  tickets: (orgId: string) => ['org', orgId, 'support'] as const,
  plans: ['billing', 'plans'] as const,
  methods: ['billing', 'methods'] as const,
}

/** Subscription state of the organisation (authoritative copy: the database). */
export function useBillingOverview(orgId: string | undefined) {
  return useQuery({
    queryKey: billingKeys.overview(orgId ?? ''),
    queryFn: () => fetchBillingOverview(orgId!),
    enabled: Boolean(orgId),
    // Expiry is time-based: re-check regularly while the app is open.
    refetchInterval: 5 * 60_000,
  })
}

export const usePlans = () => useQuery({ queryKey: billingKeys.plans, queryFn: fetchPlans })
export const usePaymentMethods = () => useQuery({ queryKey: billingKeys.methods, queryFn: fetchPaymentMethods, refetchInterval: 30_000 })
export const usePaymentRequests = (orgId: string, enabled = true) =>
  useQuery({ queryKey: billingKeys.requests(orgId), queryFn: () => fetchPaymentRequests(orgId), enabled })
export const useReceipts = (orgId: string, enabled = true) =>
  useQuery({ queryKey: billingKeys.receipts(orgId), queryFn: () => fetchReceipts(orgId), enabled })
export const useNotifications = (orgId: string, enabled = true) =>
  useQuery({ queryKey: billingKeys.notifications(orgId), queryFn: () => fetchNotifications(orgId), enabled })
export const useTickets = (orgId: string) => useQuery({ queryKey: billingKeys.tickets(orgId), queryFn: () => fetchTickets(orgId) })
