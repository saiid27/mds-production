/** Local-only authenticated ESC/POS bridge. No dependencies, no remote listener. */
import https from 'node:https'
import net from 'node:net'
import { readFileSync } from 'node:fs'
import { timingSafeEqual, createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { execFile } from 'node:child_process'
const configPath = process.env.MDS_PRINT_CONFIG
if (!configPath) throw new Error('Set MDS_PRINT_CONFIG to a private JSON configuration file')
const config = JSON.parse(readFileSync(configPath, 'utf8'))
if (!/^[A-Za-z0-9_-]{43,}$/.test(config.token ?? '')) throw new Error('Use a random base64url token of at least 32 bytes')
const origins = new Set(config.origins)
if (!origins.size || [...origins].some(o => new URL(o).origin !== o || !o.startsWith('https://'))) throw new Error('Configure exact HTTPS application origins')
const printers = config.printers
if (!Array.isArray(printers) || !printers.length || printers.some(p => !p.id || !p.name || !['system','network'].includes(p.type))) throw new Error('Configure allowed printers')
const tokenHash = createHash('sha256').update(`Bearer ${config.token}`).digest()
let busy = false
const powershell = fileURLToPath(new URL('./windows-raw.ps1', import.meta.url))
async function send(printer, bytes) {
  if (printer.type === 'network') {
    if (net.isIP(printer.host) === 0 || !Number.isInteger(printer.port) || printer.port < 1 || printer.port > 65535) throw new Error('Invalid configured network target')
    await new Promise((resolve, reject) => {
      const socket = net.createConnection({ host: printer.host, port: printer.port })
      socket.setTimeout(10000, () => socket.destroy(new Error('printer_timeout')))
      socket.on('error', reject)
      socket.on('connect', () => socket.end(bytes))
      socket.on('close', hadError => { if (!hadError) resolve() })
    })
  } else if (process.platform === 'darwin') {
    if (!printer.queue || printer.queue.startsWith('-')) throw new Error('Invalid printer queue')
    await new Promise((resolve, reject) => {
      const child = execFile('/usr/bin/lp', ['-d', printer.queue, '-o', 'raw'], { timeout: 15000 }, error => error ? reject(error) : resolve())
      child.stdin.on('error', reject)
      child.stdin.end(bytes)
    })
  } else if (process.platform === 'win32') {
    // Print data goes over stdin, never through command arguments or a shell.
    await new Promise((resolve, reject) => {
      const child = execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', powershell, '-PrinterName', printer.queue], { timeout: 15000 }, error => error ? reject(error) : resolve())
      child.stdin.on('error', reject)
      child.stdin.end(bytes.toString('base64'))
    })
  } else throw new Error('unsupported_platform')
}
const server = https.createServer({ key: readFileSync(config.key), cert: readFileSync(config.cert) }, async (req, res) => {
  const origin = req.headers.origin
  const reply = (status, value) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)) }
  if (!origins.has(origin)) return reply(403, { error: 'origin_denied' })
  res.setHeader('Access-Control-Allow-Origin', origin)
  res.setHeader('Vary', 'Origin')
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
    res.setHeader('Access-Control-Allow-Private-Network', 'true')
    res.writeHead(204); return res.end()
  }
  const given = createHash('sha256').update(req.headers.authorization ?? '').digest()
  if (!timingSafeEqual(given, tokenHash)) return reply(401, { error: 'unauthorized' })
  if (req.method === 'GET' && req.url === '/printers') return reply(200, printers.map(({ id, name }) => ({ id, name })))
  if (req.method !== 'POST' || req.url !== '/print') return reply(404, { error: 'not_found' })
  if (busy) return reply(409, { error: 'printer_busy' })
  if (!req.headers['content-type']?.startsWith('application/json')) return reply(415, { error: 'invalid_content_type' })
  busy = true
  try {
    const chunks = []; let size = 0
    for await (const chunk of req) { size += chunk.length; if (size > 3_000_000) throw new Error('job_too_large'); chunks.push(chunk) }
    const job = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    const printer = printers.find(p => p.id === job.printer)
    if (!printer || typeof job.data !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(job.data)) return reply(400, { error: 'invalid_job' })
    const bytes = Buffer.from(job.data, 'base64')
    if (!bytes.length || bytes.length > 2_000_000) return reply(400, { error: 'invalid_job' })
    await send(printer, bytes)
    reply(200, { status: 'sent' })
  } catch { reply(502, { error: 'print_failed' }) } finally { busy = false }
})
server.requestTimeout = 20000
server.headersTimeout = 10000
server.listen(config.port ?? 17443, '127.0.0.1', () => console.log('MDS printing bridge listening on loopback HTTPS'))
