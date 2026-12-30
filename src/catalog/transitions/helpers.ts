import type { Canvas } from 'canvaskit-wasm'
import { drawBlurred } from '../effects/helpers.ts'
import { clamp01, type TransitionDraw } from '../types.ts'

/** Goes from 0 to 1 in the middle part of the way, so that a change hides where most is going on. */
export const middle = (p: number, part: number) => clamp01((p - (1 - part) / 2) / part)

/** One picture over the other, `amount` of it, each blurred by so many project pixels. */
export function dissolve(x: TransitionDraw, amount: number, blur = 0) {
  // The two shares add up, so that a scene without a background fades as well.
  for (const [image, share] of [[x.from, 1 - amount], [x.to, amount]] as const) {
    if (share <= 0) continue
    const paint = x.s.use(new x.e.ck.Paint())
    paint.setAlphaf(share)
    paint.setBlendMode(x.e.ck.BlendMode.Plus)
    drawBlurred({ ...x, image }, image, blur, paint)
  }
}
/** The next scene, only where `shape` paints. Its edge is soft over so many output pixels. */
export function through(x: TransitionDraw, feather: number, shape: (c: Canvas) => void) {
  const { ck } = x.e, add = x.s.use(new ck.Paint())
  add.setBlendMode(ck.BlendMode.Plus)
  for (const [image, mode] of [[x.from, ck.BlendMode.DstOut], [x.to, ck.BlendMode.DstIn]] as const) {
    const cut = x.s.use(new ck.Paint())
    cut.setBlendMode(mode)
    if (feather > 0.1) cut.setImageFilter(x.s.use(ck.ImageFilter.MakeBlur(feather / 2, feather / 2, ck.TileMode.Decal, null)))
    x.c.saveLayer(add)
    x.c.drawImage(image, 0, 0)
    x.c.saveLayer(cut)
    shape(x.c)
    x.c.restore()
    x.c.restore()
  }
}
/** A straight edge that crosses the frame. `job` draws with 0,0 at the frame's centre and x along the way; the edge is at `at`. */
export function crossing(x: TransitionDraw, angle: number, soft: number) {
  const a = (angle * Math.PI) / 180, half = (Math.abs(Math.cos(a)) * x.w + Math.abs(Math.sin(a)) * x.h) / 2 + soft, far = 2 * (x.w + x.h + soft)
  const turned = (c: Canvas, job: () => void) => {
    c.save()
    c.translate(x.w / 2, x.h / 2)
    c.rotate(angle, 0, 0)
    job()
    c.restore()
  }
  return { at: -half + x.progress * 2 * half, far, turned }
}
