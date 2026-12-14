# Printer integration

58 mm and 80 mm thermal receipts and A4/A5 documents are supported. Browser
printing uses the installed Windows/macOS printer driver, including USB,
Bluetooth and network devices available in the system dialog. ESC/POS raw
printing uses WebUSB, Web Serial (including Bluetooth SPP exposed as a serial
port), or the local HTTPS bridge. Browser support and device drivers vary.

Arabic is rendered into a raster image before ESC/POS output to preserve shaping
and direction. Browser HTML carries language/direction. Test the actual device's
printable width, character quality, cutting and cash drawer before enabling them.

Profiles, defaults, branch, paper, copies, render mode and footer are stored per
organization. Workstation selection stays local. Device connections and bridge
pairing tokens are never persisted to the database or localStorage.

## Secure local bridge

Install Node.js on the printing workstation. Create a trusted local HTTPS
certificate for 127.0.0.1/localhost (for example through the organization's local
CA), keep its private key outside the repository, and trust only that certificate
using the operating system/browser procedure. Do not disable TLS checks.

Create a private JSON configuration OUTSIDE the repository:

```json
{
  "key": "/private/path/localhost-key.pem",
  "cert": "/private/path/localhost-cert.pem",
  "token": "REPLACE_WITH_RANDOM_BASE64URL_32_BYTES",
  "port": 17443,
  "origins": ["https://mds-production.vercel.app"],
  "printers": [
    {"id":"receipt","name":"Receipt printer","type":"system","queue":"EXACT_INSTALLED_QUEUE"},
    {"id":"network","name":"Network receipt","type":"network","host":"192.168.1.50","port":9100}
  ]
}
```

Use Windows paths on Windows. Generate a token with
`node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`.
Restrict configuration/key permissions to the workstation operator. Only list
printers and app origins that are authorized. Start on macOS with
`MDS_PRINT_CONFIG=/private/path/config.json node scripts/printing-bridge/server.mjs`.
On Windows set `$env:MDS_PRINT_CONFIG` in PowerShell, then run the same Node file.
The bridge binds only 127.0.0.1. Never expose it on the LAN or Internet.

The system transport submits raw data through macOS `lp -o raw` or Windows
Winspool via `windows-raw.ps1`. Use an ESC/POS-compatible queue. Windows script
execution must follow the workstation's existing policy; no bypass is applied.
Network output goes only to an IP/port configured locally, never an arbitrary
host supplied by the browser. Receipts use authenticated JSON requests, a
printer allowlist, payload limits and one in-flight job. Wrong origin/token
requests are rejected. There are no automatic print retries.

In printer settings choose network_bridge, enter
`https://127.0.0.1:17443`, pairing token and configured printer ID, then Connect.
The browser may require local-network permission. The app CSP allows port 17443.
The token lasts for this tab only. A successful connection checks bridge/printer
configuration; it does not prove hardware availability. Print a test receipt.

## Failure and reprinting

Commit a business operation once, then print its existing document. Printing
never creates or reposts invoices, sales or journal entries. A printer failure
returns an error and records a failed attempt; reprinting reuses the document.
Print history marks duplicate copies. A `sent` result means bytes were accepted
by the transport or handed to the print dialog, not verified paper output.

Local tests cover encoding, Arabic rasterization, HTML escaping, the commit/print
pipeline, client URL restrictions and bridge origin/token/printer checks using
a loopback test socket. No USB, Bluetooth, network printer, Windows spooler or
physical paper output has been verified in this session.
