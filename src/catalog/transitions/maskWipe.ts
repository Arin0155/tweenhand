import { choice, number, type Transition } from '../types.ts'
import { crossing, through } from './helpers.ts'

export const maskWipe: Transition = {
  id: 'maskWipe', name: 'Mask wipe', tags: ['reveal', 'circle', 'iris', 'shape', 'logo', 'wipe'],
  description: 'The next scene shows through an edge that crosses the frame, or through a shape that grows until it fills it: a circle, or your own, such as a logo.',
  params: [choice('shape', 'Shape', ['line', 'circle', 'path']), number('angle', 'Angle (degrees)', 0, -360, 360), number('feather', 'Soft edge (px)', 0, 0, 2000), { name: 'path', label: 'Own shape', type: 'path', default: '' }],
  draw(x, { shape, angle, feather, path }) {
    // Softness reaches one and a half times its size to both sides of the edge.
    const { ck } = x.e, paint = x.s.use(new ck.Paint()), soft = feather * x.k, spread = soft * 1.5
    paint.setAntiAlias(true)
    if (shape === 'line') {
      const { at, far, turned } = crossing(x, angle, spread)
      return through(x, soft, (c) => turned(c, () => c.drawRect(ck.LTRBRect(-far, -far, at, far), paint)))
    }
    const own = shape === 'path' ? ck.Path.MakeFromSVGString(path) : null, full = own && !own.isEmpty() ? filling(own, x.w + 2 * spread, x.h + 2 * spread) : null
    through(x, soft, (c) => {
      c.translate(x.w / 2, x.h / 2)
      if (own && full) {
        c.rotate(angle, 0, 0)
        c.scale(full.size * x.progress, full.size * x.progress)
        c.translate(-full.x, -full.y)
        if (x.progress > 0) c.drawPath(own, paint)
      } else c.drawCircle(0, 0, Math.max(0, x.progress * (Math.hypot(x.w, x.h) / 2 + 2 * spread) - spread), paint)
      if (own && full) {
        c.translate(full.x, full.y)
        c.scale(1 / (full.size * x.progress || 1), 1 / (full.size * x.progress || 1))
        c.rotate(-angle, 0, 0)
      }
      c.translate(-x.w / 2, -x.h / 2)
    })
    own?.delete()
  },
}
/** How large a shape has to be to cover the frame, whichever way it is turned, and its middle. Null when it has a hole in the middle, so that it never does. */
function filling(path: { contains(x: number, y: number): boolean; getBounds(): Float32Array }, w: number, h: number): { size: number; x: number; y: number } | null {
  const [l, t, r, b] = path.getBounds() as unknown as [number, number, number, number], x = (l + r) / 2, y = (t + b) / 2, reach = Math.hypot(w, h) / 2
  let most = Infinity
  for (let i = 0; i < 72; i++) {
    const a = (i * Math.PI) / 36, far = Math.hypot(r - l, b - t)
    let inside = 0
    for (let d = 0; d <= 100 && path.contains(x + (Math.cos(a) * far * d) / 100, y + (Math.sin(a) * far * d) / 100); d++) inside = (far * d) / 100
    most = Math.min(most, inside)
  }
  return most > 0 ? { size: (reach / most) * 1.02, x, y } : null
}
