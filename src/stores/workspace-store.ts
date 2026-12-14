import { create } from 'zustand'
import { persist } from 'zustand/middleware'

interface WorkspaceState {
  /** Selected organisation per user id (a device may be shared). */
  orgByUser: Record<string, string>
  branchByOrg: Record<string, string | null>
  setOrganization: (userId: string, orgId: string) => void
  setBranch: (orgId: string, branchId: string | null) => void
  clearUser: (userId: string) => void
}

/** Only identifiers are persisted — never financial data. */
export const useWorkspaceStore = create<WorkspaceState>()(
  persist(
    (set) => ({
      orgByUser: {},
      branchByOrg: {},
      setOrganization: (userId, orgId) => set((s) => ({ orgByUser: { ...s.orgByUser, [userId]: orgId } })),
      setBranch: (orgId, branchId) => set((s) => ({ branchByOrg: { ...s.branchByOrg, [orgId]: branchId } })),
      clearUser: (userId) =>
        set((s) => {
          const next = { ...s.orgByUser }
          delete next[userId]
          return { orgByUser: next }
        }),
    }),
    { name: 'mds-erp.workspace' },
  ),
)
