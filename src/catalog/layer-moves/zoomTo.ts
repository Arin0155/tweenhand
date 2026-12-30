import { boolean, type LayerMove, layer, number } from '../types.ts'

/** The camera has more to work out than a layer, so `evaluateCamera` does it. */
export const zoomTo: LayerMove = {
  id: 'zoomTo', name: 'Zoom to a layer', for: 'camera', tags: ['camera', 'detail', 'close up', 'focus', 'punch in', 'product'],
  description: 'Moves the camera of the scene until one layer fills the given part of the frame. It stays there until another one with "back" returns. Only 3D layers are seen through the camera.',
  params: [layer('to', 'Goes to'), number('fill', 'Part of the frame it fills', 0.7, 0.01, 10), boolean('back', 'Go back to where the camera was', false), { name: 'ease', label: 'Easing', type: 'ease', default: 'smooth' }],
  steady: true,
  evaluate: () => ({}),
}
