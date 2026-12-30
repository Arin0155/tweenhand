import { clamp01, type Move, number } from '../types.ts'

export const explode: Move = {
  id: 'explode', name: 'Explode and assemble', tags: ['scatter', 'burst', 'playful', 'particles', 'chaos'],
  description: 'Letters fly in from scattered places and assemble. With direction "out" they burst apart.',
  params: [number('distance', 'Scatter distance (px)', 500, 0, 5000), number('spin', 'Spin (degrees)', 180, 0, 3600), number('fade', 'Fade (0 none, 1 full)', 1, 0, 1)],
  defaults: { overlap: 0.9, order: 'random' },
  evaluate: ({ progress, params, random }) => {
    const angle = random('angle') * 2 * Math.PI, far = (0.4 + 0.6 * random('far')) * params.distance * (1 - progress)
    return {
      x: Math.cos(angle) * far, y: Math.sin(angle) * far, rotation: (random('spin') * 2 - 1) * params.spin * (1 - progress),
      scale: Math.max(0, 1 + (random('scale') - 0.5) * (1 - progress)), opacity: clamp01(1 - params.fade * (1 - clamp01(progress * 2.5))),
    }
  },
}
