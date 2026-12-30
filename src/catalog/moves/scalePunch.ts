import { clamp01, type Move, number } from '../types.ts'

export const scalePunch: Move = {
  id: 'scalePunch', name: 'Scale punch', tags: ['impact', 'bold', 'fast', 'spring', 'pop', 'playful'],
  description: 'Text lands from a larger (or smaller) size with a spring overshoot. Hard and energetic.',
  params: [number('from', 'Starting scale', 1.6, 0, 20), number('rotate', 'Starting tilt', 0, -360, 360)],
  defaults: { unit: 'word', overlap: 0.6, ease: 'bouncy' },
  evaluate: ({ progress, params }) => ({
    scale: Math.max(0, 1 + (1 - progress) * (params.from - 1)), rotation: (1 - progress) * params.rotate, opacity: clamp01(progress * 4),
  }),
}
