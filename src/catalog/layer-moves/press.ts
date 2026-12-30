import { type LayerMove, number } from '../types.ts'

const DOWN = 0.07
/** How far something is pushed in, `t` seconds after it was touched: quickly down, then a short swing back. 0 at rest, 1 all the way. */
export function pushed(t: number): number {
  if (t <= 0 || t >= 1) return 0
  if (t < DOWN) return (t / DOWN) ** 2 * (3 - (2 * t) / DOWN)
  return Math.exp(-14 * (t - DOWN)) * Math.cos(16 * (t - DOWN)) * (1 - t) / (1 - DOWN)
}
export const press: LayerMove = {
  id: 'press', name: 'Press', for: 'layer', tags: ['click', 'tap', 'button', 'ui', 'touch'],
  description: 'Goes down and springs back, like a button under a finger. A cursor that clicks does this to its button by itself.',
  params: [number('depth', 'Depth', 0.06, 0, 0.9)],
  steady: true,
  evaluate({ overall, params }) {
    const size = 1 - params.depth * pushed(overall)
    return { scaleX: size, scaleY: size }
  },
}
