import { clamp01, color, type Move } from '../types.ts'

export const colorShift: Move = {
  id: 'colorShift', name: 'Colour shift', tags: ['emphasis', 'accent', 'keyword', 'colour'],
  description: 'The chosen words change to another colour and keep it. Use "words" to accent a key word.',
  params: [color('color', 'New colour', '#5b5bff')],
  defaults: { unit: 'word', overlap: 0.5 },
  evaluate: ({ progress, params }) => ({ color: { to: params.color, amount: clamp01(progress) } }),
}
