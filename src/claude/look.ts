import { projectDuration, type Project } from '../document/schema.ts'
import { frameSize, renderFrame } from '../engine/render.ts'
import { type Engine, encodeJpeg, rgbaInfo, withScope } from '../engine/skia.ts'
import { SYSTEM_FONT } from '../engine/text.ts'

type Crop = { x: number; y: number; width: number; height: number }
const SIDE = 1560, LABEL = 26, GAP = 6, MAX_BYTES = 950_000

/** Draws one frame, or several as a labelled sheet, into a JPEG small enough to look at. */
export function look(e: Engine, dir: string, p: Project, wanted: number[], o: { crop?: Crop; blur: boolean }): { jpeg: Uint8Array; times: number[] } {
  if (!p.scenes.length) throw new Error('the project has no scenes yet')
  const last = Math.max(0, Math.round(projectDuration(p) * p.fps) - 1)
  const times = wanted.map((t) => Math.min(last, Math.round(t * p.fps)) / p.fps)
  const view = o.crop ?? { x: 0, y: 0, width: p.width, height: p.height }, tall = view.height / view.width

  // The number of columns that shows each frame largest.
  const label = times.length > 1 ? LABEL : 0
  const widthFor = (cols: number) => {
    const rows = Math.ceil(times.length / cols)
    return Math.min((SIDE - GAP * (cols - 1)) / cols, (SIDE - GAP * (rows - 1) - label * rows) / rows / tall)
  }
  const cols = times.map((_, i) => i + 1).reduce((a, b) => (widthFor(b) > widthFor(a) ? b : a))
  const cw = Math.max(1, Math.floor(Math.min(widthFor(cols), view.width * 2))), ch = Math.max(1, Math.round(cw * tall)), rows = Math.ceil(times.length / cols)
  const w = cols * cw + (cols - 1) * GAP, h = rows * (ch + label) + (rows - 1) * GAP, k = cw / view.width, [fw, fh] = frameSize(p, k)

  const { ck } = e
  const rgba = withScope((s) => {
    const surface = s.use(e.makeSurface(w, h)), c = surface.getCanvas()
    c.clear(ck.Color(38, 38, 42))
    const face = label ? ck.Typeface.MakeTypefaceFromData(e.fontBytes(SYSTEM_FONT)!) : null
    const font = face && s.use(new ck.Font(s.use(face), 17)), ink = s.use(new ck.Paint())
    ink.setColor(ck.WHITE)
    ink.setAntiAlias(true)
    times.forEach((t, i) => {
      const x = (i % cols) * (cw + GAP), y = Math.floor(i / cols) * (ch + label + GAP)
      if (font) c.drawText(`${t.toFixed(2)} s`, x + 6, y + 19, ink, font)
      const frame = s.use(ck.MakeImage(rgbaInfo(ck, fw, fh, 'Opaque'), renderFrame(e, dir, p, t, { scale: k, blurSamples: o.blur ? 8 : 1 }), fw * 4)!)
      c.save()
      c.clipRect(ck.XYWHRect(x, y + label, cw, ch), ck.ClipOp.Intersect, false)
      c.drawImage(frame, x - Math.round((view.x - view.width / 2 + p.width / 2) * k), y + label - Math.round((view.y - view.height / 2 + p.height / 2) * k))
      c.restore()
    })
    surface.flush()
    return Uint8Array.from(c.readPixels(0, 0, rgbaInfo(ck, w, h)) as Uint8Array)
  })
  for (const quality of [88, 75, 60, 45, 30, 15]) {
    const jpeg = encodeJpeg(e, rgba, w, h, quality)
    if (jpeg.length < MAX_BYTES || quality === 15) return { jpeg, times }
  }
  throw new Error('unreachable')
}
