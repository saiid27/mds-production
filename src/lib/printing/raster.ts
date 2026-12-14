/**
 * Converts rendered receipts (RGBA pixels from a canvas) into the 1-bit
 * raster format used by ESC/POS "GS v 0". Used for Arabic text and logos.
 */
export interface Bitmap {
  width: number
  height: number
  /** Row-major, 1 bit per pixel, MSB first, rows padded to whole bytes. */
  data: Uint8Array
}

/** Print density 1 (light) … 8 (dark) → luminance threshold. */
export function densityThreshold(density: number | null | undefined): number {
  const d = Math.min(8, Math.max(1, density ?? 4))
  return 96 + d * 16 // 112 … 224
}

export function toMonochrome(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, threshold = 160): Bitmap {
  const bytesPerRow = Math.ceil(width / 8)
  const data = new Uint8Array(bytesPerRow * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const alpha = rgba[i + 3]! / 255
      // Transparent pixels are paper (white).
      const lum = (0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]!) * alpha + 255 * (1 - alpha)
      if (lum < threshold) data[y * bytesPerRow + (x >> 3)]! |= 0x80 >> (x & 7)
    }
  }
  return { width, height, data }
}

/** GS v 0 commands, split into bands so small printer buffers are not overrun. */
export function rasterCommands(bmp: Bitmap, bandHeight = 128): Uint8Array[] {
  const bytesPerRow = Math.ceil(bmp.width / 8)
  const out: Uint8Array[] = []
  for (let y = 0; y < bmp.height; y += bandHeight) {
    const rows = Math.min(bandHeight, bmp.height - y)
    const header = [0x1d, 0x76, 0x30, 0x00, bytesPerRow & 0xff, (bytesPerRow >> 8) & 0xff, rows & 0xff, (rows >> 8) & 0xff]
    const band = new Uint8Array(header.length + bytesPerRow * rows)
    band.set(header, 0)
    band.set(bmp.data.subarray(y * bytesPerRow, (y + rows) * bytesPerRow), header.length)
    out.push(band)
  }
  return out
}
