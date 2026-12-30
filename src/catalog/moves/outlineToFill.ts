import { clamp01, type Move, number } from '../types.ts'

export const outlineToFill: Move = {
  id: 'outlineToFill', name: 'Outline to fill', tags: ['stroke', 'outline', 'bold', 'poster'],
  description: 'Letters start as outlines and fill in solid.',
  params: [number('width', 'Outline width (px)', 3, 0.1, 50)],
  defaults: { overlap: 0.7 },
  evaluate: ({ progress, params }) => ({ outline: clamp01(1 - progress), outlineWidth: params.width }),
}
