import { choice, clamp01, type LayerMove, number } from '../types.ts'

export const flip: LayerMove = {
  id: 'flip', name: 'Flip', for: 'layer', tags: ['3d', 'card', 'turn', 'perspective', 'reveal'],
  description: 'Turns up into view in 3D, like a card that is lifted from a table.',
  params: [choice('axis', 'Turns around', ['x', 'y']), number('angle', 'Angle', 90, -360, 360), number('fade', 'Fade', 1, 0, 1)],
  evaluate({ progress, params }) {
    const angle = (1 - progress) * params.angle
    return { [params.axis === 'x' ? 'rotateX' : 'rotateY']: angle, opacity: 1 - params.fade * (1 - clamp01(progress * 2)) }
  },
}
