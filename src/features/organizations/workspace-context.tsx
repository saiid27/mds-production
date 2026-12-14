import { createContext, useContext } from 'react'
import type { Organization } from '@/types/domain'

export interface WorkspaceContextValue {
  organization: Organization
  branchId: string | null
  can: (permission: string) => boolean
  isModuleEnabled: (code: string) => boolean
}

export const WorkspaceContext = createContext<WorkspaceContextValue | null>(null)

/** Active organisation inside the authenticated workspace (always defined there). */
export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext)
  if (!ctx) throw new Error('useWorkspace must be used inside the application workspace')
  return ctx
}
