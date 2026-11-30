// A fresh browser profile keeps recovery drafts from the benchmark separate from real projects.
const frame = document.querySelector('iframe')!
const startButton = document.querySelector<HTMLButtonElement>('#start')!
const status = document.querySelector('output')!
const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()))

async function measureInteractions(count: number, interact: (index: number) => void) {
  const elapsed: number[] = []
  for (let index = 1; index <= count; index++) {
    const start = performance.now()
    interact(index)
    await nextFrame()
    await nextFrame()
    elapsed.push(performance.now() - start)
  }
  elapsed.sort((first, second) => first - second)
  return Math.round(elapsed[Math.floor(elapsed.length / 2)])
}

async function run() {
  const editor = frame.contentDocument!
  editor.querySelector<HTMLButtonElement>('[aria-labelledby="welcome-modal-title"] button')?.click()
  const input = editor.querySelector<HTMLInputElement>('input[type=file]')!
  const fixture = document.createElement('canvas')
  fixture.width = 2048
  fixture.height = 1536
  const context = fixture.getContext('2d')!
  context.fillStyle = '#df4567'
  context.fillRect(0, 0, fixture.width, fixture.height)
  const jpeg = await new Promise<Blob | null>(resolve => fixture.toBlob(resolve, 'image/jpeg'))
  if (!jpeg) throw new Error('JPEG generation failed')
  const files = new DataTransfer()
  for (let index = 0; index < 500; index++) {
    files.items.add(new File([jpeg], `photo-${index}.jpg`, { type: 'image/jpeg' }))
  }
  const start = performance.now()
  input.files = files.files
  input.dispatchEvent(new Event('change', { bubbles: true }))
  while (true) {
    await nextFrame()
    const preview = editor.querySelector('canvas')
    const pixel = preview?.getContext('2d')?.getImageData(preview.width / 2, preview.height / 2, 1, 1)
    if (pixel && pixel.data[0] > 100) break
    if (performance.now() - start > 90000) throw new Error('Timed out waiting for preview')
  }
  const firstPreview = Math.round(performance.now() - start)
  const slider = editor.querySelector<HTMLInputElement>('[aria-label="Seek timeline"]')!
  const scrub = await measureInteractions(12, index => {
    slider.value = String(index * 3)
    slider.dispatchEvent(new Event('input', { bubbles: true }))
  })
  editor.querySelector<HTMLButtonElement>('[aria-label="Expand slide grid"]')!.click()
  await nextFrame()
  const grid = editor.querySelector('[data-index]')!.parentElement!.parentElement!
  const scroll = await measureInteractions(14, index => { grid.scrollTop = index * 150 })
  const cards = grid.querySelectorAll('[data-index]').length
  status.textContent = `First preview ${firstPreview} ms · median scrub ${scrub} ms · median grid scroll ${scroll} ms · ${cards} mounted cards`
}

frame.addEventListener('load', () => {
  startButton.disabled = false
  status.textContent = 'Use a fresh browser profile for this benchmark.'
})
startButton.onclick = async () => {
  startButton.disabled = true
  status.textContent = 'Importing and scrubbing…'
  try { await run() }
  catch (error) { status.textContent = String(error) }
}
