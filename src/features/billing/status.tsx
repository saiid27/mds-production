import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import type { AccessState, PaymentStatus } from '@/services/billing'

const STATE_VARIANT: Record<AccessState, 'success' | 'info' | 'warning' | 'destructive' | 'muted'> = {
  active: 'success', trial: 'info', expired: 'warning', none: 'muted', suspended: 'destructive', archived: 'muted',
}
const PAYMENT_VARIANT: Record<PaymentStatus, 'success' | 'info' | 'warning' | 'destructive' | 'muted'> = {
  draft: 'muted', pending: 'warning', under_review: 'info', approved: 'success', rejected: 'destructive', cancelled: 'muted',
}

export function AccessStateBadge({ state }: { state: AccessState }) {
  const { t } = useTranslation()
  return <Badge variant={STATE_VARIANT[state]}>{t(`billing:state.${state}`)}</Badge>
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  const { t } = useTranslation()
  return <Badge variant={PAYMENT_VARIANT[status]}>{t(`billing:payment_status.${status}`)}</Badge>
}

