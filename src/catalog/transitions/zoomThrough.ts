import { multiply, scale, translate } from '../../engine/matrix.ts'
import { smear } from '../effects/helpers.ts'
import { number, type Transition } from '../types.ts'
import { dissolve, middle } from './helpers.ts'

export const zoomThrough: Transition = {
  id: 'zoomThrough', name: 'Zoom through', tags: ['speed', 'dive', 'warp', 'launch', 'energy', 'camera'],
  description: 'Flies into a point of the old scene and out into the next one at one speed. Put the point on the button or word that leads on.',
  params: [number('x', 'Point, sideways (px)', 0, -10000, 10000), number('y', 'Point, up or down (px)', 0, -10000, 10000), number('amount', 'How far in', 6, 1, 50), number('blur', 'Speed blur', 0.4, 0, 2)],
  view(side, progress, { x, y, amount }) {
    // Both grow at the same rate, so the speed carries across the cut.
    const size = amount ** (side === 'out' ? progress : progress - 1)
    return multiply(translate(x, y), scale(size, size), translate(-x, -y))
  },
  draw(x, { x: px, y: py, blur }) {
    const speed = blur * Math.sin(Math.PI * x.progress), mixed = (c: typeof x.c) => dissolve({ ...x, c }, middle(x.progress, 0.3))
    if (speed < 0.01) return mixed(x.c)
    const image = x.s.use(x.e.withSurface(x.w, x.h, (surface, c) => (mixed(c), surface.makeImageSnapshot()))), cx = x.w / 2 + px * x.k, cy = x.h / 2 + py * x.k
    smear({ ...x, image }, 6, (c, step, side) => {
      const k = Math.exp(speed * step * side)
      c.translate(cx, cy)
      c.scale(k, k)
      c.translate(-cx, -cy)
    })
  },
}
