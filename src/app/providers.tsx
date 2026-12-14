import { useEffect, type ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Direction } from 'radix-ui'
import { Toaster } from 'sonner'
import { queryClient } from '@/lib/query-client'
import { AuthProvider } from '@/features/auth/auth-provider'
import { TooltipProvider } from '@/components/ui/tooltip'
import { applyTheme, useUiStore } from '@/stores/ui-store'
import { languageDirection } from '@/i18n'

function ThemeSync() {
  const theme = useUiStore((s) => s.theme)
  useEffect(() => {
    applyTheme(theme)
    if (theme !== 'system') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => applyTheme('system')
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [theme])
  return null
}

export function AppProviders({ children }: { children: ReactNode }) {
  const { i18n } = useTranslation()
  const dir = languageDirection(i18n.resolvedLanguage ?? 'fr')
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <Direction.Provider dir={dir}>
          <TooltipProvider delayDuration={300}>
            <ThemeSync />
            {children}
            <Toaster richColors closeButton position={dir === 'rtl' ? 'bottom-left' : 'bottom-right'} dir={dir} />
          </TooltipProvider>
        </Direction.Provider>
      </AuthProvider>
    </QueryClientProvider>
  )
}
