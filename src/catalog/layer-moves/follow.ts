import { type LayerMove, layer, number } from '../types.ts'

export const follow: LayerMove = {
  id: 'follow', name: 'Follow', for: 'layer', tags: ['trail', 'chase', 'delay', 'attach', 'parent', 'lag'],
  description: 'Goes the way that another layer goes, a little later. Several in a row make a trail.',
  params: [layer('layer', 'Layer'), number('delay', 'Delay (s)', 0.1, 0, 60), number('amount', 'Amount', 1, -10, 10)],
  steady: true,
  after: ({ delay }) => delay,
  evaluate({ time, duration, params, whereIs }) {
    const late = Math.min(duration, time - params.delay)
    if (late <= 0) return {}
    const from = whereIs(params.layer, 0), now = whereIs(params.layer, late)
    return from && now ? { x: (now.x - from.x) * params.amount, y: (now.y - from.y) * params.amount } : {}
  },
}
