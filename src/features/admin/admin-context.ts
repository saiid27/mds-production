import { createContext, useContext } from 'react'
import type { AdminMe, PlatformPermission } from '@/services/admin'

export interface AdminContextValue {
  me: AdminMe
  /** UX only: the database re-checks every permission on every call. */
  can: (permission: PlatformPermission) => boolean
}
export const AdminContext = createContext<AdminContextValue | null>(null)
export function useAdmin(): AdminContextValue {
  const ctx = useContext(AdminContext)
  if (!ctx) throw new Error('useAdmin must be used inside <AdminLayout>')
  return ctx
}
