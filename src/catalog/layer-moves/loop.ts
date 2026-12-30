import { choice, type LayerMove, number } from '../types.ts'

export const loop: LayerMove = {
  id: 'loop', name: 'Loop', for: 'layer', tags: ['repeat', 'cycle', 'pulse', 'idle', 'endless', 'ping pong'],
  description: "Plays a stretch of the layer's own keyframes again and again, for as long as the move lasts.",
  params: [number('from', 'Stretch begins at (s)', 0, 0, 3600), number('length', 'Stretch lasts (s)', 1, 0.01, 3600), choice('mode', 'Mode', ['repeat', 'back and forth'])],
  steady: true,
  evaluate: () => ({}),
  time(t, { from, length, mode }) {
    const round = Math.floor(t / length + 1e-6), part = Math.max(0, t - round * length)
    return from + (mode === 'repeat' || round % 2 === 0 ? part : length - part)
  },
}
