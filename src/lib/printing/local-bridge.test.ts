import { afterEach, describe, expect, it, vi } from 'vitest'
import { connectBridge } from './local-bridge'
const options = { url: 'https://127.0.0.1:17443', token: 'pairing-token', printer: 'receipt' }
afterEach(() => vi.unstubAllGlobals())
describe('local printing bridge', () => {
  it.each(['http://127.0.0.1:17443', 'https://attacker.test', 'https://127.0.0.1.attacker.test', 'https://user:pass@localhost:17443', 'https://localhost:17443/path'])('rejects unsafe bridge URL %s', async url => {
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher)
    await expect(connectBridge({ ...options, url })).rejects.toThrow('invalid_bridge_url')
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('requires a real authenticated bridge response and an allowed printer', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }))
    await expect(connectBridge(options)).rejects.toThrow('bridge_request_failed')
  })
  it('rejects a printer missing from the bridge allowlist', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [] }))
    await expect(connectBridge(options)).rejects.toThrow('printer_not_found')
  })
  it('sends bytes once and propagates printing failures without retries', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => [{ id: 'receipt', name: 'Receipt printer' }] }).mockResolvedValueOnce({ ok: false })
    vi.stubGlobal('fetch', fetcher)
    const transport = await connectBridge(options)
    await expect(transport.write(new Uint8Array([27, 64]))).rejects.toThrow('bridge_request_failed')
    expect(fetcher).toHaveBeenCalledTimes(2)
    const call = fetcher.mock.calls[1]!
    expect(JSON.parse(call[1].body)).toEqual({ printer: 'receipt', data: 'G0A=' })
    await transport.close()
    await expect(transport.write(new Uint8Array([27]))).rejects.toThrow('printer_not_connected')
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
})
