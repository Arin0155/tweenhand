import { clamp01, type Move, number } from '../types.ts'

export const blurIn: Move = {
  id: 'blurIn', name: 'Blur in', tags: ['soft', 'focus', 'clean', 'premium', 'cinematic'],
  description: 'Letters come into focus from a soft blur while settling to size.',
  params: [number('blur', 'Starting blur (px)', 24, 0, 300), number('scale', 'Starting scale', 1.08, 0, 10)],
  defaults: { overlap: 0.9 },
  evaluate: ({ progress, params }) => ({
    blur: Math.max(0, (1 - progress) * params.blur), opacity: clamp01(progress), scale: 1 + (1 - progress) * (params.scale - 1),
  }),
}
