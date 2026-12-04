import { createRenderCanvas, getRenderContext } from './renderCanvas'
import type { SlideEffectOverrides } from '../types/slideshow'

export type ForegroundOutline = NonNullable<SlideEffectOverrides['foregroundOutline']>

export function prepareForegroundParallax(bitmap: ImageBitmap, outline: ForegroundOutline) {
  const path = new Path2D()
  path.moveTo(outline[0].x, outline[0].y)
  for (const point of outline.slice(1)) path.lineTo(point.x, point.y)
  path.closePath()

  // Only the narrow strip uncovered by the moving cutout is visible. Extend
  // neighboring background colors into its footprint once at bounded resolution.
  const scale = Math.min(1, 640 / Math.max(bitmap.width, bitmap.height))
  const patch = createRenderCanvas()
  const width = patch.width = Math.max(1, Math.round(bitmap.width * scale))
  const height = patch.height = Math.max(1, Math.round(bitmap.height * scale))
  const ctx = getRenderContext(patch, true)
  ctx.scale(width, height)
  ctx.fill(path)
  const mask = ctx.getImageData(0, 0, width, height).data
  ctx.clearRect(0, 0, 1, 1)
  ctx.drawImage(bitmap, 0, 0, 1, 1)
  const pixels = ctx.getImageData(0, 0, width, height)
  for (let row = 0; row < height; row++) {
    const rowStart = row * width
    let column = 0
    while (column < width) {
      if (!mask[(rowStart + column) * 4 + 3]) {
        column++
        continue
      }
      const start = column
      while (column < width && mask[(rowStart + column) * 4 + 3]) column++
      if (start === 0 && column === width) continue
      const left = start > 0 ? Math.max(0, start - 2) : Math.min(width - 1, column + 1)
      const right = column < width ? Math.min(width - 1, column + 1) : left
      for (let x = start; x < column; x++) {
        const source = (rowStart + (x - start < column - x ? left : right)) * 4
        pixels.data.copyWithin((rowStart + x) * 4, source, source + 4)
      }
    }
  }
  ctx.putImageData(pixels, 0, 0)
  return { path, patch, outline }
}
