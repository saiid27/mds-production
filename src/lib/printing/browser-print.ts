/**
 * Prints a self-contained HTML document through the browser's print dialog
 * using a hidden iframe, so no application chrome is printed. The user picks
 * any installed system printer (USB, network, Bluetooth, PDF) in that dialog.
 * The browser does not report whether paper actually came out: a resolved
 * promise means "handed to the print dialog", nothing more.
 */
export function printHtmlDocument(html: string, timeoutMs = 60_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const iframe = document.createElement('iframe')
    iframe.setAttribute('aria-hidden', 'true')
    iframe.setAttribute('data-print-frame', '')
    Object.assign(iframe.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0', visibility: 'hidden' })
    let done = false
    const finish = (err?: Error) => {
      if (done) return
      done = true
      setTimeout(() => iframe.remove(), 1000)
      if (err) reject(err)
      else resolve()
    }
    iframe.onload = () => {
      const win = iframe.contentWindow
      if (!win) return finish(new Error('print_unavailable'))
      const images = Array.from(win.document.images)
      const ready = Promise.all(images.map((img) => (img.complete ? Promise.resolve() : new Promise((r) => { img.onload = img.onerror = () => r(undefined) }))))
      void ready.then(() => {
        try {
          win.addEventListener('afterprint', () => finish(), { once: true })
          win.focus()
          win.print()
          // Some browsers do not fire afterprint for iframes.
          setTimeout(() => finish(), timeoutMs)
        } catch {
          finish(new Error('print_unavailable'))
        }
      })
    }
    iframe.srcdoc = html
    document.body.appendChild(iframe)
  })
}
