import { type Move, number } from '../types.ts'

export const weightShift: Move = {
  id: 'weightShift', name: 'Weight shift', tags: ['variable font', 'thin', 'bold', 'type', 'premium'],
  description: 'Letters grow from one font weight to their own. Needs a variable font; System works.',
  params: [number('from', 'Starting weight', 100, 1, 1000)],
  defaults: { overlap: 0.85 },
  evaluate: ({ progress, weight, params }) => ({ weight: progress === 1 ? null : params.from + (weight - params.from) * progress }),
}
