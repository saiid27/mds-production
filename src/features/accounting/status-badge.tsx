import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import type { JournalStatus } from '@/types/domain'

const VARIANT: Record<JournalStatus, 'muted' | 'warning' | 'info' | 'success'> = {
  draft: 'muted',
  pending_approval: 'warning',
  approved: 'info',
  posted: 'success',
}

export function JournalStatusBadge({ status, reversed }: { status: JournalStatus; reversed?: boolean }) {
  const { t } = useTranslation()
  return (
    <span className="inline-flex gap-1">
      <Badge variant={VARIANT[status]}>{t(`accounting:status.${status}`)}</Badge>
      {reversed && <Badge variant="destructive">{t('accounting:status.reversed')}</Badge>}
    </span>
  )
}
