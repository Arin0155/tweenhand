import { clamp01, type LayerMove, number } from '../types.ts'

export const fade: LayerMove = {
  id: 'fade', name: 'Fade', for: 'layer', tags: ['soft', 'calm', 'simple', 'appear', 'dissolve'],
  description: 'Appears or disappears in place, sharp or out of a soft blur. The quietest way in.',
  params: [number('blur', 'Blur (px)', 0, 0, 500)],
  defaults: { ease: 'smooth' },
  evaluate: ({ progress, params }) => ({ opacity: clamp01(progress), blur: Math.max(0, 1 - progress) * params.blur }),
}
