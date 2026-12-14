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
    let readinessTimer: ReturnType<typeof setTimeout> | undefined
    let dialogTimer: ReturnType<typeof setTimeout> | undefined
    const finish = (err?: Error) => {
      if (done) return
      done = true
      clearTimeout(readinessTimer); clearTimeout(dialogTimer)
      setTimeout(() => iframe.remove(), 1000)
      if (err) reject(err)
      else resolve()
    }
    iframe.onload = () => {
      const win = iframe.contentWindow
      if (!win) return finish(new Error('print_unavailable'))
      const images = Array.from(win.document.images)
      const ready = Promise.all([win.document.fonts.load('14px "Cairo"'), win.document.fonts.ready, ...images.map((img) => (img.complete ? Promise.resolve() : new Promise((r) => { img.onload = img.onerror = () => r(undefined) })))])
      readinessTimer = setTimeout(() => finish(new Error('print_unavailable')), 15000)
      void ready.then(() => {
        if (done) return
        clearTimeout(readinessTimer)
        try {
          win.addEventListener('afterprint', () => finish(), { once: true })
          win.focus()
          win.print()
          // Some browsers do not fire afterprint for iframes.
          if (!done) dialogTimer = setTimeout(() => finish(), timeoutMs)
        } catch {
          finish(new Error('print_unavailable'))
        }
      }).catch(() => finish(new Error('print_unavailable')))
    }
    iframe.srcdoc = html
    document.body.appendChild(iframe)
  })
}
