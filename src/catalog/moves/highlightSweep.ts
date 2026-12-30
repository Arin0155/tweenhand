import { clamp01, color, type Move, number } from '../types.ts'

export const highlightSweep: Move = {
  id: 'highlightSweep', name: 'Highlight sweep', tags: ['marker', 'emphasis', 'bar', 'background', 'keyword'],
  description: 'A coloured bar grows left to right behind the chosen words and stays. Pair it with "words" and colorShift.',
  params: [color('color', 'Bar colour', '#5b5bff'), number('padX', 'Side padding (px)', 14, 0, 500), number('padY', 'Top and bottom padding (px)', 10, 0, 500), number('radius', 'Corner radius', 8, 0, 500)],
  defaults: { unit: 'word', overlap: 0.3 },
  evaluate: ({ progress, params }) => ({
    highlight: { amount: clamp01(progress), color: params.color, padX: params.padX, padY: params.padY, radius: params.radius },
  }),
}
