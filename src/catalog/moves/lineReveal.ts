import { type Move, number } from '../types.ts'

export const lineReveal: Move = {
  id: 'lineReveal', name: 'Masked line reveal', tags: ['mask', 'reveal', 'clean', 'premium', 'title'],
  description: 'Text rises from behind an invisible edge. The classic premium title entrance; works with unit line, word or char.',
  params: [number('distance', 'Distance (share of line height)', 1.1, -3, 3), number('rotate', 'Starting tilt', 0, -45, 45)],
  defaults: { unit: 'line', overlap: 0.8 },
  evaluate: ({ progress, line, params }) => ({
    y: (1 - progress) * (line.bottom - line.top) * params.distance, rotation: (1 - progress) * params.rotate, clipToLine: progress !== 1,
  }),
}
