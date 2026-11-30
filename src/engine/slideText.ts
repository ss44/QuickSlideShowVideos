import type { SlideImage } from '../types/slideshow'
import type { RenderContext } from './renderCanvas'

export function drawSlideText(ctx: RenderContext, width: number, height: number, slide: SlideImage) {
  const text = slide.caption?.trim()
  if (!text) return
  ctx.save()
  const maxWidth = width * 0.86
  const fontSize = Math.min(width, height) * (slide.titleCard ? 0.075 : 0.048)
  ctx.font = `600 ${fontSize}px sans-serif`
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'center'
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/)) {
    const candidate = line ? `${line} ${word}` : word
    if (line && ctx.measureText(candidate).width > maxWidth) {
      lines.push(line)
      line = word
    } else {
      line = candidate
    }
  }
  lines.push(line)
  const lineHeight = fontSize * 1.25
  const blockHeight = lineHeight * lines.length
  const top = slide.titleCard ? (height - blockHeight) / 2 : height * 0.94 - blockHeight
  if (!slide.titleCard) {
    ctx.fillStyle = 'rgba(0,0,0,0.72)'
    ctx.fillRect(width * 0.045, top - fontSize * 0.18, width * 0.91, blockHeight + fontSize * 0.36)
  }
  ctx.fillStyle = '#fff'
  lines.forEach((value, index) => ctx.fillText(value, width / 2, top + (index + 0.5) * lineHeight, maxWidth))
  ctx.restore()
}
