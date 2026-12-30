import { clamp01, type Move, number } from '../types.ts'

export const wordCascade: Move = {
  id: 'wordCascade', name: 'Word cascade', tags: ['rise', 'fade', 'stagger', 'body', 'clean'],
  description: 'Words rise a short way and fade in one after another. Quiet; good for longer sentences.',
  params: [number('distance', 'Rise (px)', 40, -1000, 1000)],
  defaults: { unit: 'word', overlap: 0.75 },
  evaluate: ({ progress, params }) => ({ y: (1 - progress) * params.distance, opacity: clamp01(progress) }),
}
