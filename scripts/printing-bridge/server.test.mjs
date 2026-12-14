import { test } from 'node:test'
import assert from 'node:assert/strict'
import https from 'node:https'
import net from 'node:net'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'

test('local bridge enforces origin, pairing token and printer allowlist', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'mds-bridge-test-'))
  const key = join(folder, 'key.pem'), cert = join(folder, 'cert.pem')
  execFileSync('openssl', ['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-days','1','-subj','/CN=localhost'], { stdio: 'ignore' })
  const received = []
  const printer = net.createServer(socket => { socket.on('data', bytes => received.push(bytes)) })
  printer.listen(0, '127.0.0.1'); await once(printer, 'listening')
  const probe = net.createServer(); probe.listen(0, '127.0.0.1'); await once(probe, 'listening'); const port = probe.address().port; await new Promise(r => probe.close(r))
  const token = randomBytes(32).toString('base64url')
  const config = join(folder, 'config.json')
  writeFileSync(config, JSON.stringify({ key, cert, token, port, origins: ['https://erp.example.test'], printers: [{ id: 'test', name: 'Test socket', type: 'network', host: '127.0.0.1', port: printer.address().port }] }))
  const child = spawn(process.execPath, ['scripts/printing-bridge/server.mjs'], { env: { ...process.env, MDS_PRINT_CONFIG: config }, stdio: ['ignore','pipe','pipe'] })
  async function request(path, { origin = 'https://erp.example.test', auth = `Bearer ${token}`, method = 'GET', body } = {}) {
    return new Promise((resolve, reject) => {
      // Test-only self-signed certificate. Production browser requires a trusted local certificate.
      const req = https.request({ host: '127.0.0.1', port, path, method, rejectUnauthorized: false, headers: { Origin: origin, Authorization: auth, 'Content-Type': 'application/json' } }, res => {
        let data = ''; res.on('data', chunk => { data += chunk }); res.on('end', () => resolve({ status: res.statusCode, data: data ? JSON.parse(data) : null }))
      }); req.on('error', reject); req.end(body ? JSON.stringify(body) : undefined)
    })
  }
  try {
    await Promise.race([once(child.stdout, 'data'), once(child, 'exit').then(() => { throw new Error('Bridge did not start') }), new Promise((_, reject) => setTimeout(() => reject(new Error('Startup timeout')), 5000).unref())])
    assert.equal((await request('/printers', { origin: 'https://evil.example.test' })).status, 403)
    assert.equal((await request('/printers', { auth: 'Bearer wrong' })).status, 401)
    assert.deepEqual((await request('/printers')).data, [{ id: 'test', name: 'Test socket' }])
    assert.equal((await request('/print', { method: 'POST', body: { printer: 'not-allowed', data: 'G0A=' } })).status, 400)
    assert.equal(received.length, 0)
    assert.equal((await request('/print', { method: 'POST', body: { printer: 'test', data: 'G0A=' } })).status, 200)
    assert.deepEqual(Buffer.concat(received), Buffer.from([27,64]))
  } finally {
    child.kill(); await once(child, 'exit'); await new Promise(r => printer.close(r)); rmSync(folder, { recursive: true, force: true })
  }
})
