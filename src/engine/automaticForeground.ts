import type { ForegroundOutline } from './foregroundParallax'
import { createRenderCanvas, getRenderContext } from './renderCanvas'

// The photo margins provide samples of the background at the same height as
// the subject. This suits a portrait against a wall or a product on a backdrop.
export function detectForeground(pixels: ImageData): ForegroundOutline | null {
  const { width, height, data } = pixels
  if (Math.min(width, height) < 12) return null
  const labels = new Int32Array(width * height)
  const margin = Math.max(2, Math.round(width * 0.06))
  // On head-and-shoulders portraits the lower margins often belong to
  // clothing. Use a common backdrop color when the upper borders agree.
  const borderSamples: number[][] = []
  for (let y = 0; y < height * 0.65; y += 2) {
    for (const x of [1, width - 2]) {
      const offset = (y * width + x) * 4
      borderSamples.push([data[offset], data[offset + 1], data[offset + 2]])
    }
  }
  const backdrop = [0, 1, 2].map(channel =>
    borderSamples.map(sample => sample[channel]).sort((a, b) => a - b)[Math.floor(borderSamples.length / 2)])
  const uniformBackdrop = borderSamples.filter(sample =>
    sample.every((value, channel) => Math.abs(value - backdrop[channel]) < 19)).length > borderSamples.length * 0.85

  for (let y = 0; y < height; y++) {
    const left = [0, 0, 0], right = [0, 0, 0]
    for (let x = 0; x < margin; x++) {
      for (let channel = 0; channel < 3; channel++) {
        left[channel] += data[(y * width + x) * 4 + channel] / margin
        right[channel] += data[(y * width + width - 1 - x) * 4 + channel] / margin
      }
    }
    for (let x = 0; x < width; x++) {
      const index = y * width + x
      let distance = 0
      for (let channel = 0; channel < 3; channel++) {
        const background = uniformBackdrop ? backdrop[channel] : left[channel] + (right[channel] - left[channel]) * x / (width - 1)
        distance += (data[index * 4 + channel] - background) ** 2
      }
      if (distance > 3 * (uniformBackdrop ? 18 : 34) ** 2 && data[index * 4 + 3] > 128) labels[index] = -1
    }
  }

  // Count connected candidate regions. A group shot or a busy backdrop
  // should not turn into a single cutout spanning several people.
  const queue = new Int32Array(labels.length)
  let largest = 0, winner = 0, total = 0, label = 0
  for (let seed = 0; seed < labels.length; seed++) {
    if (labels[seed] !== -1) continue
    labels[seed] = ++label
    queue[0] = seed
    let count = 1
    function visit(index: number) {
      if (labels[index] !== -1) return
      labels[index] = label
      queue[count++] = index
    }
    for (let head = 0; head < count; head++) {
      const index = queue[head]
      if (index % width > 0) visit(index - 1)
      if (index % width < width - 1) visit(index + 1)
      visit(index - width)
      visit(index + width)
    }
    total += count
    if (count > largest) { largest = count; winner = label }
  }
  const coverage = largest / labels.length
  if (coverage < 0.055 || coverage > 0.72 || largest < total * 0.85) return null

  // Follow the left and right silhouette of the dominant component. Reject
  // fragmented or low-contrast outlines before bridging small interior holes.
  const leftEdge: ForegroundOutline = [], rightEdge: ForegroundOutline = []
  let enclosed = 0, strongEdges = 0, sidesTouching = 0
  for (let y = 0; y < height; y++) {
    const start = y * width
    const row = labels.subarray(start, start + width)
    const left = row.indexOf(winner)
    if (left < 0) continue
    const right = row.lastIndexOf(winner)
    enclosed += right - left + 1
    if (left === 0 || right === width - 1) sidesTouching++
    for (const [x, direction] of [[left, 1], [right, -1]]) {
      const inside = (start + Math.max(left, Math.min(right, x + direction))) * 4
      const outside = (start + Math.max(0, Math.min(width - 1, x - 2 * direction))) * 4
      let contrast = 0
      for (let channel = 0; channel < 3; channel++) contrast += (data[inside + channel] - data[outside + channel]) ** 2
      if (contrast > 3 * 24 ** 2) strongEdges++
    }
    const rowY = (y + 0.5) / height
    leftEdge.push({ x: left / width, y: rowY })
    rightEdge.push({ x: (right + 1) / width, y: rowY })
  }
  const rows = leftEdge.length
  if (largest < enclosed * 0.87 || strongEdges < (rows - sidesTouching) * (uniformBackdrop ? 1.2 : 1.5) || sidesTouching > rows * (uniformBackdrop ? 0.55 : 0.15)) return null
  if (rows < height * 0.2) return null
  if (leftEdge[rows - 1].y >= 1 - 0.5 / height) {
    leftEdge[rows - 1].y = rightEdge[rows - 1].y = 1
  }
  return leftEdge.concat(rightEdge.reverse())
}

const outlines = new WeakMap<ImageBitmap, ForegroundOutline | null>()

const originalSamples = new WeakMap<ImageBitmap, ReturnType<typeof createRenderCanvas>>()

function sampleForeground(bitmap: ImageBitmap) {
  const canvas = createRenderCanvas()
  const scale = Math.min(1, 96 / Math.max(bitmap.width, bitmap.height))
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const ctx = getRenderContext(canvas, true)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return canvas
}

export function automaticForeground(bitmap: ImageBitmap) {
  const cached = outlines.get(bitmap)
  if (cached !== undefined) return cached
  const canvas = originalSamples.get(bitmap) ?? sampleForeground(bitmap)
  const ctx = getRenderContext(canvas, true)
  const outline = detectForeground(ctx.getImageData(0, 0, canvas.width, canvas.height))
  originalSamples.delete(bitmap)
  outlines.set(bitmap, outline)
  return outline
}

// Keep the same small source sample across preview and export resolutions.
// Defer pixel readback and analysis until the effect is enabled.
export function transferAutomaticForeground(source: ImageBitmap, resized: ImageBitmap) {
  originalSamples.set(resized, sampleForeground(source))
}
