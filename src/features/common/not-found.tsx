import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Construction } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/states'

export function NotFoundContent() {
  const { t } = useTranslation()
  return (
    <EmptyState
      icon={Construction}
      title={t('common:not_found_title')}
      description={t('common:not_found_text')}
      action={<Button asChild variant="outline"><Link to="/">{t('common:back_home')}</Link></Button>}
      className="m-6"
    />
  )
}
