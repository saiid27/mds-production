import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Building2, Check, ChevronsUpDown, GitBranch, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useBranches, useCurrentBranch, useCurrentOrganization } from '@/features/organizations/use-workspace'
import { useWorkspace } from '@/features/organizations/workspace-context'

export function OrganizationSwitcher() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { organization } = useWorkspace()
  const { organizations, switchOrganization } = useCurrentOrganization()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="max-w-52 justify-between" aria-label={t('app:topbar.switch_organization')}>
          <Building2 />
          <span className="truncate">{organization.name}</span>
          <ChevronsUpDown className="opacity-50" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>{t('app:topbar.organizations')}</DropdownMenuLabel>
        {organizations.map((o) => (
          <DropdownMenuItem key={o.id} onSelect={() => void switchOrganization(o.id).then(() => navigate('/app'))}>
            <span className="flex-1 truncate">{o.name}</span>
            {o.id === organization.id && <Check className="text-secondary" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate('/onboarding')}>
          <Plus /> {t('app:topbar.new_organization')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function BranchSwitcher() {
  const { t } = useTranslation()
  const { organization } = useWorkspace()
  const branches = useBranches(organization.id)
  const { branchId, setBranchId } = useCurrentBranch(organization.id)
  const active = (branches.data ?? []).filter((b) => b.is_active)
  if (active.length < 2) return null
  const current = active.find((b) => b.id === branchId)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="max-w-44" aria-label={t('app:topbar.switch_branch')}>
          <GitBranch />
          <span className="truncate">{current?.name ?? t('app:topbar.all_branches')}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        <DropdownMenuItem onSelect={() => setBranchId(null)}>
          <span className="flex-1">{t('app:topbar.all_branches')}</span>
          {!branchId && <Check className="text-secondary" />}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {active.map((b) => (
          <DropdownMenuItem key={b.id} onSelect={() => setBranchId(b.id)}>
            <span className="flex-1 truncate">{b.name}</span>
            {b.id === branchId && <Check className="text-secondary" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
