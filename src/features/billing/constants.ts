import type { AccessState, PaymentStatus } from '@/services/billing'
export const ACCESS_STATES: AccessState[] = ['active', 'trial', 'expired', 'none', 'suspended', 'archived']
export const PAYMENT_STATUSES: PaymentStatus[] = ['draft', 'pending', 'under_review', 'approved', 'rejected', 'cancelled']
