import { boolean, type LayerMove, layer, number } from '../types.ts'
import { pushed } from './press.ts'

/** The click comes at this part of the move, when the cursor has arrived. */
const CLICK = 0.8
export const cursor: LayerMove = {
  id: 'cursor', name: 'Cursor', for: 'layer', tags: ['mouse', 'pointer', 'click', 'ui', 'demo', 'button', 'product'],
  description: 'Travels in a slight curve to a point on another layer and clicks it, and that layer goes down under the click. The click comes at 80 % of the length. The tip is the anchor of the cursor.',
  params: [layer('to', 'Goes to'), number('curve', 'Curve', 0.2, -2, 2), boolean('click', 'Click', true), number('pointX', 'Point X, from left (0) to right (1)', 0.5, -5, 5), number('pointY', 'Point Y, from top (0) to bottom (1)', 0.5, -5, 5),
    { name: 'ease', label: 'Easing', type: 'ease', default: 'smooth' }],
  steady: true, alone: true, share: CLICK, after: () => 1,
  touches: ({ to, click }, duration) => (click && to ? { layer: to, at: duration * CLICK } : null),
  evaluate({ progress: p, time, duration, params, own, whereIs }) {
    // It heads for the place where its target will be at the click, and stays there.
    const to = whereIs(params.to, duration * CLICK, [params.pointX, params.pointY]), size = 1 - (params.click ? 0.15 * pushed(time - duration * CLICK) : 0)
    if (!to || time <= 0) return {}
    const x = to.x - own.x, y = to.y - own.y, bend = p >= 1 ? 0 : Math.sin(Math.PI * p) * params.curve * 0.5
    return { x: x * p - y * bend, y: y * p + x * bend, scaleX: size, scaleY: size }
  },
}
