import { type Move, number } from '../types.ts'

export const wave: Move = {
  id: 'wave', name: 'Wave', tags: ['loop', 'float', 'playful', 'sine'],
  description: 'Letters bob in a travelling wave for as long as the move lasts, then settle.',
  params: [number('amplitude', 'Height (px)', 18, 0, 1000), number('speed', 'Waves per second', 1.2, 0, 20), number('spread', 'Wave length (letters)', 8, 1, 200), number('tilt', 'Tilt (degrees)', 0, 0, 90)],
  defaults: { overlap: 1, ease: 'linear' },
  evaluate: ({ index, overall, time, params }) => {
    const size = Math.min(1, overall * 6, (1 - overall) * 4), phase = 2 * Math.PI * (time * params.speed - index / params.spread)
    return overall >= 1 ? {} : { y: -Math.sin(phase) * params.amplitude * size, rotation: Math.cos(phase) * params.tilt * size }
  },
}
