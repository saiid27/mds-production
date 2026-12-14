import { useCallback, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { useWorkspace } from '@/features/organizations/workspace-context'
import { usePrinterConnection, usePrinterStore } from '@/stores/printer-store'
import { fetchPrinterProfiles, type PrintDocumentType } from '@/services/printing'
import type { Paper, PrinterProfile, ReceiptData } from '@/lib/printing/types'
import { printDocument, PrintError } from './print-service'

export const printKeys = {
  profiles: (orgId: string) => ['org', orgId, 'printers'] as const,
  jobs: (orgId: string) => ['org', orgId, 'print-jobs'] as const,
}

export function usePrinterProfiles(orgId: string) {
  return useQuery({ queryKey: printKeys.profiles(orgId), queryFn: () => fetchPrinterProfiles(orgId) })
}

/** The profile used by this workstation: its own choice, else the branch / organisation default. */
export function resolveProfile(profiles: PrinterProfile[], chosenId: string | null | undefined, branchId: string | null): PrinterProfile | null {
  return (
    profiles.find((p) => p.id === chosenId) ??
    profiles.find((p) => p.is_default && p.branch_id === branchId && branchId !== null) ??
    profiles.find((p) => p.is_default && p.branch_id === null) ??
    null
  )
}

/**
 * Print a document with this workstation's printer. Failures are shown and
 * recorded; they never affect the document being printed.
 */
export function usePrint() {
  const { t } = useTranslation()
  const { organization, branchId } = useWorkspace()
  const profiles = usePrinterProfiles(organization.id)
  const chosen = usePrinterStore((s) => s.profileByOrg[organization.id])
  const transport = usePrinterConnection((s) => s.transport)
  const queryClient = useQueryClient()
  const [printing, setPrinting] = useState(false)
  const profile = resolveProfile(profiles.data ?? [], chosen, branchId)

  const print = useCallback(
    async (documentType: PrintDocumentType, documentId: string | null, data: ReceiptData, paper?: Paper) => {
      setPrinting(true)
      try {
        const res = await printDocument({
          orgId: organization.id, branchId, documentType, documentId, data, profile, paper, transport,
          duplicateLabel: (copy) => t('printing:duplicate', { copy }),
        })
        toast.success(res.copyNumber > 1 ? t('printing:printed_copy', { copy: res.copyNumber }) : t('printing:printed'))
        return true
      } catch (e) {
        const code = e instanceof PrintError ? e.code : 'print_failed'
        toast.error(t(`printing:errors.${code}`, { defaultValue: t('printing:errors.print_failed') }))
        return false
      } finally {
        setPrinting(false)
        void queryClient.invalidateQueries({ queryKey: printKeys.jobs(organization.id) })
      }
    },
    [organization.id, branchId, profile, transport, t, queryClient],
  )
  return { print, printing, profile }
}
