import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { registerSW } from 'virtual:pwa-register'

/** Registers the service worker and asks before activating a new version. */
export function PwaUpdatePrompt() {
  const { t } = useTranslation()
  useEffect(() => {
    if (!('serviceWorker' in navigator) || import.meta.env.DEV) return
    const update = registerSW({
      onNeedRefresh() {
        toast(t('common:pwa.update_available'), {
          duration: Infinity,
          action: { label: t('common:pwa.reload'), onClick: () => void update(true) },
        })
      },
      onOfflineReady() {
        toast.success(t('common:pwa.offline_ready'))
      },
    })
  }, [t])
  return null
}
