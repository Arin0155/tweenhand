import { type LayerMove, number } from '../types.ts'

export const cardStack: LayerMove = {
  id: 'cardStack', name: 'Card stack', for: 'layer', tags: ['cards', 'pile', 'deck', 'fan', 'spread', 'gallery', 'features'],
  description: 'For a group: its layers wait in a pile, the last one in front, and spread out to their own places. Direction out gathers them.',
  params: [number('offsetX', 'Pile, sideways step (px)', 0, -10000, 10000), number('offsetY', 'Pile, step up or down (px)', -24, -10000, 10000), number('shrink', 'Smaller with each step', 0.06, 0, 1), number('fan', 'Fan (degrees)', 0, -180, 180)],
  children: true,
  evaluate({ progress, index, count, params, own }) {
    const deep = count - 1 - index, left = 1 - progress
    return {
      x: (params.offsetX * deep - own.x) * left, y: (params.offsetY * deep - own.y) * left, rotation: params.fan * deep * left,
      scaleX: Math.max(0, 1 - params.shrink * deep * left), scaleY: Math.max(0, 1 - params.shrink * deep * left),
    }
  },
}
