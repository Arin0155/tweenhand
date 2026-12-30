import { clamp01, type LayerMove, number } from '../types.ts'

export const pop: LayerMove = {
  id: 'pop', name: 'Pop', for: 'layer', tags: ['playful', 'bouncy', 'spring', 'badge', 'button', 'icon'],
  description: 'Grows from nothing past its size and settles. For badges, icons, buttons and avatars.',
  params: [number('from', 'Starting size', 0, 0, 10), number('bounce', 'Bounce', 0.35, 0, 1), number('fade', 'Fade', 1, 0, 1)],
  defaults: { ease: 'linear' },
  evaluate({ progress: p, params }) {
    // A swing that dies out. Without bounce it is over before it could go past the end.
    const left = p >= 1 ? 0 : (1 - p) ** 2 * Math.cos(Math.PI * (0.5 + 2 * params.bounce) * p), size = Math.max(0, 1 + (params.from - 1) * left)
    return { scaleX: size, scaleY: size, opacity: 1 - params.fade * (1 - clamp01(p * 4)) }
  },
}
