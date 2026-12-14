import { useTranslation } from 'react-i18next'
import { Wifi, WifiOff } from 'lucide-react'
import { useOnline } from '@/hooks/use-online'
import { Tooltip } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

export function ConnectionStatus({ className }: { className?: string }) {
  const online = useOnline()
  const { t } = useTranslation()
  return (
    <Tooltip content={online ? t('common:connection.online_hint') : t('common:connection.offline_hint')}>
      <span
        role="status"
        className={cn(
          'inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-xs font-medium',
          online ? 'text-success' : 'bg-warning/15 text-amber-700 dark:text-warning',
          className,
        )}
      >
        {online ? <Wifi className="size-3.5" aria-hidden /> : <WifiOff className="size-3.5" aria-hidden />}
        <span className={cn(online && 'sr-only')}>{online ? t('common:connection.online') : t('common:connection.offline')}</span>
      </span>
    </Tooltip>
  )
}
