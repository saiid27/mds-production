import type { PrinterTransport } from './transports'

export interface BridgeOptions { url: string; token: string; printer: string }
function endpoint(url: string, path: string) {
  const parsed = new URL(url)
  if (parsed.protocol !== 'https:' || !['127.0.0.1', 'localhost'].includes(parsed.hostname) || parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') throw new Error('invalid_bridge_url')
  return new URL(path, parsed).href
}
async function request(options: BridgeOptions, path: string, body?: object): Promise<unknown> {
  const response = await fetch(endpoint(options.url, path), {
    method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${options.token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined, cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(20000),
  })
  if (!response.ok) throw new Error('bridge_request_failed')
  return response.json()
}
export async function connectBridge(options: BridgeOptions): Promise<PrinterTransport> {
  if (!options.token || !options.printer) throw new Error('bridge_not_configured')
  const printers = await request(options, '/printers')
  if (!Array.isArray(printers)) throw new Error('bridge_request_failed')
  const printer = printers.find((p: { id?: string; name?: string }) => p.id === options.printer)
  if (!printer || typeof printer.name !== 'string') throw new Error('printer_not_found')
  let open = true
  return {
    kind: 'localbridge', label: printer.name,
    get connected() { return open },
    async write(data) {
      if (!open) throw new Error('printer_not_connected')
      let binary = ''
      for (const byte of data) binary += String.fromCharCode(byte)
      const result = await request(options, '/print', { printer: options.printer, data: btoa(binary) })
      if (!result || typeof result !== 'object' || !('status' in result) || result.status !== 'sent') throw new Error('printer_write_failed')
    },
    async close() { open = false },
  }
}
