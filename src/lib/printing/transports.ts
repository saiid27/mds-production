/**
 * Direct printer connections from the browser. Only APIs that exist for raw
 * byte streams are used:
 *   - Web Serial (serial and USB-serial / Bluetooth SPP ports exposed as COM/tty)
 *   - WebUSB (USB printer-class or vendor bulk endpoints)
 * Both are available in Chromium-based desktop browsers only, over HTTPS,
 * and require the user to pick the device in a browser permission prompt.
 * Network raw printing uses the authenticated loopback HTTPS bridge
 * implemented separately in local-bridge.ts (see PRINTER_INTEGRATION.md).
 */
export type TransportKind = 'webserial' | 'webusb' | 'localbridge'

export interface PrinterTransport {
  readonly kind: TransportKind
  readonly label: string
  readonly connected: boolean
  write(data: Uint8Array): Promise<void>
  close(): Promise<void>
}

export const capabilities = () => ({
  webserial: typeof navigator !== 'undefined' && 'serial' in navigator,
  webusb: typeof navigator !== 'undefined' && 'usb' in navigator,
  webbluetooth: typeof navigator !== 'undefined' && 'bluetooth' in navigator,
  secureContext: typeof window !== 'undefined' && window.isSecureContext,
})

const CHUNK = 512

class SerialTransport implements PrinterTransport {
  readonly kind = 'webserial'
  private open = true
  private port: SerialPort
  readonly label: string
  constructor(port: SerialPort, label: string) {
    this.port = port
    this.label = label
  }
  get connected() {
    return this.open && Boolean(this.port.writable)
  }
  async write(data: Uint8Array) {
    if (!this.port.writable) throw new Error('printer_not_connected')
    const writer = this.port.writable.getWriter()
    try {
      for (let i = 0; i < data.length; i += CHUNK) await writer.write(data.subarray(i, i + CHUNK))
    } finally {
      writer.releaseLock()
    }
  }
  async close() {
    this.open = false
    await this.port.close().catch(() => undefined)
  }
}

class UsbTransport implements PrinterTransport {
  readonly kind = 'webusb'
  private device: USBDevice
  private iface: number
  private endpoint: number
  readonly label: string
  constructor(device: USBDevice, iface: number, endpoint: number, label: string) {
    this.device = device
    this.iface = iface
    this.endpoint = endpoint
    this.label = label
  }
  get connected() {
    return this.device.opened
  }
  async write(data: Uint8Array) {
    if (!this.device.opened) throw new Error('printer_not_connected')
    for (let i = 0; i < data.length; i += CHUNK) {
      const result = await this.device.transferOut(this.endpoint, data.slice(i, i + CHUNK))
      if (result.status !== 'ok') throw new Error('printer_write_failed')
    }
  }
  async close() {
    await this.device.releaseInterface(this.iface).catch(() => undefined)
    await this.device.close().catch(() => undefined)
  }
}

async function openSerial(port: SerialPort, baudRate: number): Promise<PrinterTransport> {
  if (!port.writable) await port.open({ baudRate })
  const info = port.getInfo()
  const label = info.usbVendorId ? `Serial ${info.usbVendorId.toString(16)}:${(info.usbProductId ?? 0).toString(16)}` : 'Serial port'
  return new SerialTransport(port, label)
}

async function openUsb(device: USBDevice): Promise<PrinterTransport> {
  await device.open()
  if (device.configuration === null) await device.selectConfiguration(1)
  // Prefer the printer class (7); otherwise any interface with a bulk OUT endpoint.
  const ifaces = device.configuration?.interfaces ?? []
  const pick = [...ifaces].sort((a, b) => Number(b.alternate.interfaceClass === 7) - Number(a.alternate.interfaceClass === 7))
    .find((i) => i.alternate.endpoints.some((e) => e.direction === 'out' && e.type === 'bulk'))
  if (!pick) {
    await device.close().catch(() => undefined)
    throw new Error('printer_no_bulk_endpoint')
  }
  await device.claimInterface(pick.interfaceNumber)
  const ep = pick.alternate.endpoints.find((e) => e.direction === 'out' && e.type === 'bulk')!
  return new UsbTransport(device, pick.interfaceNumber, ep.endpointNumber, device.productName || `USB ${device.vendorId.toString(16)}:${device.productId.toString(16)}`)
}

/** Opens the browser device picker (must be called from a user gesture). */
export async function requestPrinter(kind: Exclude<TransportKind, 'localbridge'>, baudRate = 9600): Promise<PrinterTransport> {
  const caps = capabilities()
  if (kind === 'webserial') {
    if (!caps.webserial) throw new Error('transport_unsupported')
    return openSerial(await navigator.serial.requestPort(), baudRate)
  }
  if (!caps.webusb) throw new Error('transport_unsupported')
  return openUsb(await navigator.usb.requestDevice({ filters: [] }))
}

/** Re-opens a device the user already granted on this browser (no prompt). */
export async function reconnectPrinter(kind: TransportKind, baudRate = 9600): Promise<PrinterTransport | null> {
  const caps = capabilities()
  if (kind === 'webserial' && caps.webserial) {
    const [port] = await navigator.serial.getPorts()
    return port ? openSerial(port, baudRate) : null
  }
  if (kind === 'webusb' && caps.webusb) {
    const [device] = await navigator.usb.getDevices()
    return device ? openUsb(device) : null
  }
  return null
}
