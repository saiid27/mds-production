import { Link, useParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/states'
import { PLANNED_MODULES } from '@/app/navigation'
import { useWorkspace } from '@/features/organizations/workspace-context'
import { NotFoundContent } from './not-found'

/** Honest placeholder for modules scheduled in later roadmap phases. */
export function PlannedModulePage() {
  const { module = '' } = useParams()
  const { t } = useTranslation()
  const { isModuleEnabled } = useWorkspace()
  const item = PLANNED_MODULES.find((m) => m.key === module)
  if (!item) return <NotFoundContent />
  return (
    <EmptyState
      icon={item.icon}
      title={t(`app:nav.items.${item.key}`)}
      description={
        <>
          {t('app:planned.text', { phase: item.phase })}
          {item.module && !isModuleEnabled(item.module) && <span className="mt-2 block">{t('app:planned.not_enabled')}</span>}
        </>
      }
      action={<Button asChild variant="outline"><Link to="/app">{t('app:nav.items.dashboard')}</Link></Button>}
    />
  )
}
