import { NAVIGATION, type NavItem } from '@/app/navigation'
import { useWorkspace } from '@/features/organizations/workspace-context'

/** Navigation filtered by the member's permissions and the organization's enabled modules. */
export function useVisibleNavigation() {
  const { can, isModuleEnabled } = useWorkspace()
  const visible = (item: NavItem) => (!item.permission || can(item.permission)) && (!item.module || isModuleEnabled(item.module) || item.status === 'planned')
  return NAVIGATION.map((g) => ({ ...g, items: g.items.filter(visible) })).filter((g) => g.items.length > 0)
}
