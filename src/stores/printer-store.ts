import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { PrinterTransport } from '@/lib/printing/transports'

interface WorkstationPrinters {
  /** Printer profile used by THIS device/workstation, per organisation. */
  profileByOrg: Record<string, string | null>
  /** Serial baud rate for this workstation (Web Serial only). */
  baudRate: number
  setProfile: (orgId: string, profileId: string | null) => void
  setBaudRate: (baud: number) => void
  reset: (orgId: string) => void
}

/** Device-level printer binding: identifiers and settings only. */
export const usePrinterStore = create<WorkstationPrinters>()(
  persist(
    (set) => ({
      profileByOrg: {},
      baudRate: 9600,
      setProfile: (orgId, profileId) => set((s) => ({ profileByOrg: { ...s.profileByOrg, [orgId]: profileId } })),
      setBaudRate: (baudRate) => set({ baudRate }),
      reset: (orgId) => set((s) => ({ profileByOrg: { ...s.profileByOrg, [orgId]: null }, baudRate: 9600 })),
    }),
    { name: 'mds-erp.printers' },
  ),
)

/**
 * The open hardware connection (per browser tab, never persisted). `connected`
 * is true only while the browser reports an open port/device.
 */
interface ConnectionState {
  transport: PrinterTransport | null
  setTransport: (t: PrinterTransport | null) => void
}
export const usePrinterConnection = create<ConnectionState>()((set) => ({
  transport: null,
  setTransport: (transport) => set({ transport }),
}))
