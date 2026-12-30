import type { CanvasKit } from 'canvaskit-wasm'
import init from 'canvaskit-wasm/full'
import wasm from '../../../node_modules/canvaskit-wasm/bin/full/canvaskit.wasm?url'
import { renderFrame } from '../../engine/render.ts'
import { createEngine, type Engine } from '../../engine/skia.ts'
import type { Render, Rendered } from '../bridge.ts'
import { windowFiles } from './files.ts'

const ck = await (init as unknown as (o: object) => Promise<CanvasKit>)({ locateFile: () => wasm }), files = windowFiles()
type Chip = { engine: Engine; lost(): boolean }
/** Has its own connection to the graphics chip, so that the preview goes on beside it. */
function connect(): Chip {
  const canvas = new OffscreenCanvas(1, 1), context = ck.GetWebGLContext(canvas, { antialias: 0, alpha: 0 }), chip = context ? ck.MakeWebGLContext(context) : null
  if (!chip) throw new Error('the graphics chip is not available')
  chip.setResourceCacheLimitBytes(512e6)
  return { engine: createEngine(ck, files, chip), lost: () => canvas.getContext('webgl2')!.isContextLost() }
}

let chip: Chip | null = null
function draw({ dir, project, blurSamples, at, fps, clear }: Render, frame: number): Rendered {
  // Sleep or another display can take the chip away, and the picture is black then. So it is drawn again.
  for (let i = 0; i < 3; i++) {
    try {
      chip ??= connect()
      const rgba = renderFrame(chip.engine, dir, project, at + frame / fps, { blurSamples, clear })
      if (!chip.lost()) return { frame, rgba }
    } catch (e) {
      if (!chip || !chip.lost()) return { frame, error: (e as Error).message }
    }
    chip = null
  }
  return { frame, error: 'the graphics chip stopped three times' }
}
onmessage = ({ data: job, ports: [port] }: MessageEvent<Render>) => {
  port!.onmessage = ({ data }: MessageEvent<number | 'end'>) => (data === 'end' ? close() : port!.postMessage(draw(job, data)))
}
postMessage('ready')
