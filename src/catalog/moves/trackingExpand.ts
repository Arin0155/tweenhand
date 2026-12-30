import { clamp01, type Move, number } from '../types.ts'

export const trackingExpand: Move = {
  id: 'trackingExpand', name: 'Tracking expand', tags: ['spacing', 'letters', 'logo', 'premium', 'cinematic'],
  description: "Letters spread from the line's centre to their final spacing. Suits a logo or a single short word.",
  params: [number('amount', 'How closed they start (1 = stacked)', 0.35, -2, 1)],
  defaults: { overlap: 1 },
  evaluate: ({ progress, box, line, params }) => ({
    x: (line.x + line.width / 2 - box.x - box.width / 2) * (1 - progress) * params.amount, opacity: clamp01(progress * 1.5),
  }),
}
