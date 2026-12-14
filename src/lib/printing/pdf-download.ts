import { receiptHtml } from './receipt-html'
import { isThermal, PAPER_WIDTH_MM, type Paper, type ReceiptData } from './types'

/** Render shaped Arabic through the browser, then paginate without splitting item rows. */
export async function downloadReceiptPdf(data: ReceiptData, paper: Paper): Promise<void> {
  const [{ jsPDF }, { default: html2canvas }] = await Promise.all([import('jspdf'), import('html2canvas')])
  const frame = document.createElement('iframe')
  const mm = PAPER_WIDTH_MM[paper]
  Object.assign(frame.style, { position: 'fixed', left: '-10000px', top: '0', width: `${mm * 96 / 25.4}px`, height: '1000px', border: '0' })
  frame.setAttribute('aria-hidden', 'true')
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('print_unavailable')), 15000)
      frame.onload = () => { clearTimeout(timer); resolve() }
      frame.srcdoc = receiptHtml(data, paper)
      document.body.appendChild(frame)
    })
    const doc = frame.contentDocument!
    await Promise.race([Promise.all([doc.fonts.ready, ...Array.from(doc.images).map(img => img.decode().catch(() => undefined))]), new Promise((_, reject) => setTimeout(() => reject(new Error('print_unavailable')), 15000))])
    const receipt = doc.querySelector<HTMLElement>('.receipt')!
    if (!isThermal(paper)) { receipt.style.width = `${mm - 24}mm`; receipt.style.margin = '0 12mm' }
    const canvas = await html2canvas(receipt, { scale: 2, backgroundColor: '#ffffff', useCORS: true, imageTimeout: 10000 })
    const printableWidth = isThermal(paper) ? mm - 4 : mm - 24
    const pxPerMm = canvas.width / printableWidth
    const pageHeight = isThermal(paper) ? Math.min(5000, canvas.height / pxPerMm + 4) : paper === 'a4' ? 297 : 210
    const margin = isThermal(paper) ? 2 : 12
    const capacity = Math.floor((pageHeight - margin * 2) * pxPerMm)
    const pdf = new jsPDF({ orientation: pageHeight < mm ? 'landscape' : 'portrait', unit: 'mm', format: [mm, pageHeight], compress: true })
    pdf.setProperties({ title: `${data.title} ${data.invoiceNumber || data.receiptNumber || ''}`, author: data.business.name })
    const rect = receipt.getBoundingClientRect()
    const boundaries = Array.from(receipt.querySelectorAll('tr, .doc-head, .footer')).map(el => Math.round((el.getBoundingClientRect().bottom - rect.top) * 2))
    const thead = receipt.querySelector('thead')
    const measuredHeader = !isThermal(paper) && thead ? Math.round((thead.getBoundingClientRect().bottom - rect.top) * 2) : 0
    const headerHeight = measuredHeader <= capacity * 0.4 ? measuredHeader : 0
    const header = document.createElement('canvas'); header.width = canvas.width; header.height = headerHeight
    if (headerHeight) header.getContext('2d')!.drawImage(canvas,0,0,canvas.width,headerHeight,0,0,canvas.width,headerHeight)
    let y = 0
    while (y < canvas.height) {
      const room = capacity - (y ? headerHeight + 12 : 0)
      const max = Math.min(canvas.height, y + room)
      const candidates = boundaries.filter(b => b > y + room * 0.45 && b <= max)
      const end = max === canvas.height ? max : candidates.length ? Math.max(...candidates) : max
      const slice = document.createElement('canvas'); slice.width = canvas.width; slice.height = end - y
      slice.getContext('2d')!.drawImage(canvas, 0, y, canvas.width, end - y, 0, 0, canvas.width, end - y)
      if (y) {
        pdf.addPage([mm, pageHeight], pageHeight < mm ? 'landscape' : 'portrait')
        if (headerHeight) pdf.addImage(header,'PNG',margin,margin,printableWidth,headerHeight / pxPerMm)
      }
      pdf.addImage(slice, 'PNG', margin, margin + (y ? (headerHeight + 12) / pxPerMm : 0), printableWidth, slice.height / pxPerMm)
      y = end
    }
    if (!isThermal(paper)) for (let page = 1; page <= pdf.getNumberOfPages(); page++) {
      pdf.setPage(page); pdf.setFontSize(8); pdf.text(`${data.invoiceNumber || data.receiptNumber || ''} | ${page} / ${pdf.getNumberOfPages()}`, mm / 2, pageHeight - 4, { align: 'center' })
    }
    pdf.save(`${(data.invoiceNumber || data.receiptNumber || 'invoice').replace(/[^\w-]/g, '_')}.pdf`)
  } finally { frame.remove() }
}
