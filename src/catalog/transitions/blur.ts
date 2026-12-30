import { number, type Transition } from '../types.ts'
import { dissolve, middle } from './helpers.ts'

export const blur: Transition = {
  id: 'blur', name: 'Blur dissolve', tags: ['soft', 'fade', 'calm', 'crossfade', 'premium'],
  description: 'The old scene goes out of focus and the next one comes into it. With no blur it is a plain dissolve.',
  params: [number('amount', 'Blur at the middle (px)', 60, 0, 400)],
  draw: (x, { amount }) => dissolve(x, middle(x.progress, amount ? 0.5 : 1), amount * Math.sin(Math.PI * x.progress)),
}
