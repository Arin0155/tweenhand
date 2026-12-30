import { choice, clamp01, type LayerMove, type LayerState, number } from '../types.ts'

/** The part that shows when a share `p` of the box has been uncovered. */
export function uncovered(from: string, p: number): LayerState['clip'] {
  p = clamp01(p)
  if (from === 'middle') return [0.5 - p / 2, 0, 0.5 + p / 2, 1]
  return from === 'left' ? [0, 0, p, 1] : from === 'right' ? [1 - p, 0, 1, 1] : from === 'top' ? [0, 0, 1, p] : [0, 1 - p, 1, 1]
}
const AWAY: Record<string, [number, number]> = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] }
export const wipe: LayerMove = {
  id: 'wipe', name: 'Wipe', for: 'layer', tags: ['mask', 'reveal', 'clean', 'edge', 'screenshot'],
  description: 'An edge travels across and uncovers the layer inside its own box. Precise and calm.',
  params: [choice('from', 'From', Object.keys(AWAY)), number('slide', 'Slide (px)', 0, 0, 10000)],
  defaults: { ease: 'smooth' },
  evaluate({ progress, params }) {
    const [x, y] = AWAY[params.from]!, left = (1 - progress) * params.slide
    return { clip: uncovered(params.from, progress), x: x * left, y: y * left }
  },
}
