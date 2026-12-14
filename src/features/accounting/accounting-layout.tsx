import { NavLink, Outlet } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ACCOUNTING_TABS } from '@/app/navigation'
import { cn } from '@/lib/utils'

export function AccountingLayout() {
  const { t } = useTranslation()
  return (
    <div>
      <nav className="no-print -mx-1 mb-5 flex gap-1 overflow-x-auto border-b pb-px" aria-label={t('app:nav.items.accounting')}>
        {ACCOUNTING_TABS.map((tab) => (
          <NavLink
            key={tab.key}
            to={tab.path}
            className={({ isActive }) =>
              cn(
                'flex shrink-0 items-center gap-2 border-b-2 border-transparent px-3 py-2 text-sm font-medium text-muted-foreground hover:text-foreground',
                isActive && 'border-secondary text-foreground',
              )
            }
          >
            <tab.icon className="size-4" />
            {t(`accounting:tabs.${tab.key}`)}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  )
}
