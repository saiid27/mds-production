import { NavLink } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Lock } from 'lucide-react'
import { useWorkspace } from '@/features/organizations/workspace-context'
import { cn } from '@/lib/utils'
import { Tooltip } from '@/components/ui/tooltip'
import { Logo, LogoMark } from './logo'
import { useVisibleNavigation } from './use-visible-navigation'


export function SidebarNav({ collapsed, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const { t } = useTranslation()
  const { isModuleEnabled } = useWorkspace()
  const groups = useVisibleNavigation()
  return (
    <nav aria-label={t('app:nav.main')} className="flex-1 overflow-y-auto px-2 py-3">
      {groups.map((group) => (
        <div key={group.key} className="mb-4">
          {!collapsed && (
            <p className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/60">
              {t(`app:nav.groups.${group.key}`)}
            </p>
          )}
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const planned = item.status === 'planned'
              const inactive = Boolean(item.module && !isModuleEnabled(item.module))
              const label = t(`app:nav.items.${item.key}`)
              const link = (
                <NavLink
                  to={item.path}
                  end={item.path === '/app'}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cn(
                      'flex h-9 items-center gap-3 rounded-md px-3 text-sm text-sidebar-foreground transition-colors hover:bg-sidebar-active/70 hover:text-white',
                      isActive && 'bg-sidebar-active font-medium text-sidebar-active-foreground',
                      (planned || inactive) && 'opacity-60',
                      collapsed && 'justify-center px-0',
                    )
                  }
                >
                  <item.icon className="size-4 shrink-0" aria-hidden />
                  {!collapsed && <span className="flex-1 truncate">{label}</span>}
                  {!collapsed && planned && <Lock className="size-3" aria-label={t('app:nav.planned')} />}
                </NavLink>
              )
              return <li key={item.key}>{collapsed ? <Tooltip content={label} side="right">{link}</Tooltip> : link}</li>
            })}
          </ul>
        </div>
      ))}
    </nav>
  )
}

export function AppSidebar({ collapsed }: { collapsed: boolean }) {
  return (
    <aside
      className={cn(
        'no-print sticky top-0 hidden h-dvh shrink-0 flex-col bg-sidebar transition-[width] duration-200 lg:flex',
        collapsed ? 'w-16' : 'w-64',
      )}
    >
      <div className={cn('flex h-14 items-center border-b border-white/10 px-4', collapsed && 'justify-center px-0')}>
        {collapsed ? <LogoMark /> : <Logo inverted />}
      </div>
      <SidebarNav collapsed={collapsed} />
    </aside>
  )
}
