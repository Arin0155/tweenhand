import { applyEase } from '../../engine/animate.ts'
import { simulateDrop, trackAt } from '../../engine/physics.ts'
import { boolean, type Move, number } from '../types.ts'

export const physicsDrop: Move = {
  id: 'physicsDrop', name: 'Physics drop', tags: ['physics', 'gravity', 'fall', 'bounce', 'collide', 'playful'],
  description: 'Letters (or words) fall, bounce and knock into each other on an invisible floor, then spring into place. Direction "out" lets resting text fall apart. Give it 2 seconds or more.',
  params: [
    number('gravity', 'Gravity (px/s²)', 3200, 0, 20000), number('bounce', 'Bounce', 0.35, 0, 0.95), number('friction', 'Friction', 0.5, 0, 2),
    number('spin', 'Starting spin (degrees/s)', 160, 0, 2000), number('floor', 'Floor below the text (px)', 60, -2000, 4000),
    number('height', 'Drop height (px)', 700, 0, 5000), number('spread', 'Height variation (px)', 500, 0, 5000),
    boolean('settle', 'Spring into place at the end', true), number('settleShare', 'Share of the time spent settling', 0.3, 0.05, 0.9),
  ],
  defaults: { overlap: 1 },
  prepare({ boxes, floor, seconds, params, random }) {
    const falling = params.direction === 'out'
    return simulateDrop(boxes, { ...params, floor: floor + params.floor, height: falling ? 0 : params.height, spread: falling ? 0 : params.spread } as Parameters<typeof simulateDrop>[1], seconds, random)
  },
  evaluate({ overall, time, duration, track, pivot, params }) {
    if (params.direction === 'out' && time <= 0) return {}
    const settles = params.settle && params.direction === 'in'
    if (!track || (settles && overall >= 1)) return {}
    const at = trackAt(track, Math.min(time, duration)), begin = 1 - params.settleShare
    const home = settles && overall > begin ? applyEase({ bezier: [0.5, 0, 0.1, 1] }, (overall - begin) / params.settleShare, 1) : 0
    const upright = 360 * Math.round(at.rotation / 360)
    return { x: at.x * (1 - home), y: at.y * (1 - home), rotation: (at.rotation - upright) * (1 - home) + upright * (home ? 0 : 1), pivot }
  },
}
