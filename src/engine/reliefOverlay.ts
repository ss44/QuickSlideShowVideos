import { createRenderCanvas, getRenderContext } from './renderCanvas'

// A bounded detail layer keeps contour widths proportional to the photo while
// the underlying full-resolution bitmap retains its texture in large exports.
export function createReliefOverlay(bitmap: ImageBitmap) {
  const scale = Math.min(1, 768 / Math.max(bitmap.width, bitmap.height))
  const canvas = createRenderCanvas()
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = getRenderContext(canvas, true)
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
  const luminance = new Uint8Array(canvas.width * canvas.height)
  const { data } = pixels
  for (let index = 0; index < luminance.length; index++) {
    const offset = index * 4
    luminance[index] = 0.299 * data[offset] + 0.587 * data[offset + 1] + 0.114 * data[offset + 2]
  }

  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const index = y * canvas.width + x
      const offset = index * 4
      const value = luminance[index]
      const left = luminance[x > 0 ? index - 1 : index]
      const above = luminance[y > 0 ? index - canvas.width : index]
      // Signed gradients give opposing edges warm rim light and dark ink.
      // Stepped midtones suggest painted surfaces even in low-detail areas.
      const relief = (value - left + value - above) * 1.8
      const toneStep = Math.round(value / 42) * 42 - value
      const lighting = relief + toneStep * 0.8
      const opacity = data[offset + 3] / 255
      data[offset] = lighting > 0 ? 255 : 25
      data[offset + 1] = lighting > 0 ? 220 : 20
      data[offset + 2] = lighting > 0 ? 167 : 40
      data[offset + 3] = Math.min(175, Math.abs(lighting)) * opacity
    }
  }
  context.putImageData(pixels, 0, 0)
  return canvas
}
