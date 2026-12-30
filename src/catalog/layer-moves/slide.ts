import { choice, clamp01, type LayerMove, number } from '../types.ts'

const FROM: Record<string, [number, number]> = { bottom: [0, 1], top: [0, -1], left: [-1, 0], right: [1, 0] }
export const slide: LayerMove = {
  id: 'slide', name: 'Slide', for: 'layer', tags: ['clean', 'card', 'rise', 'enter', 'panel'],
  description: 'Comes in from one side while it fades in. The everyday move for cards, panels and screenshots.',
  params: [choice('from', 'From', Object.keys(FROM)), number('distance', 'Distance (px)', 120, 0, 10000), number('fade', 'Fade', 1, 0, 1)],
  evaluate({ progress, params }) {
    const [x, y] = FROM[params.from]!, left = (1 - progress) * params.distance
    return { x: x * left, y: y * left, opacity: 1 - params.fade * (1 - clamp01(progress)) }
  },
}
