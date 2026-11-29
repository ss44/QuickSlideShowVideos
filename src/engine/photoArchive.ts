import type { ExportProgress } from '../types/slideshow'
import { decodeOrientedImageBitmap } from './imageCache'

async function readPhotoAsJpeg(file: File): Promise<Blob> {
  // File extensions and browser-supplied MIME types can be missing or misleading.
  const signature = new Uint8Array(await file.slice(0, 3).arrayBuffer())
  if (signature[0] === 0xff && signature[1] === 0xd8 && signature[2] === 0xff) return file

  const bitmap = await decodeOrientedImageBitmap(file)
  const canvas = document.createElement('canvas')
  try {
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Image conversion requires a 2D canvas.')
    context.fillStyle = 'white'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(bitmap, 0, 0)
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(blob => {
        if (blob?.type === 'image/jpeg') resolve(blob)
        else reject(new Error(`Could not convert ${file.name} to JPEG.`))
      }, 'image/jpeg', 0.95)
    })
  } finally {
    bitmap.close()
    canvas.width = canvas.height = 0
  }
}

export async function exportPhotoArchive(
  files: File[],
  signal: AbortSignal,
  onProgress: (update: ExportProgress) => void,
) {
  const startTime = performance.now()
  function report(completed: number) {
    const elapsedMs = performance.now() - startTime
    onProgress({
      phase: completed === files.length ? 'finalizing' : 'preparing',
      currentFrame: completed,
      totalFrames: files.length,
      percent: Math.floor(100 * completed / files.length),
      elapsedMs,
      estimatedRemainingMs: completed ? elapsedMs * (files.length - completed) / completed : null,
      message: completed === files.length ? 'Finalizing ZIP…' : `Adding photo ${completed + 1} of ${files.length}…`,
    })
  }
  report(0)
  const { ZipWriter, BlobReader, BlobWriter } = await import('@zip.js/zip.js')
  const archive = new ZipWriter(new BlobWriter('application/zip'), { level: 0, useWebWorkers: false })
  const digits = Math.max(4, String(files.length).length)
  for (const [index, file] of files.entries()) {
    signal.throwIfAborted()
    const jpeg = await readPhotoAsJpeg(file)
    signal.throwIfAborted()
    await archive.add(`${String(index + 1).padStart(digits, '0')}.jpg`, new BlobReader(jpeg), { signal })
    report(index + 1)
  }
  const blob = await archive.close()
  signal.throwIfAborted()
  return { blob, fileName: 'slideshow-photos.zip' }
}
