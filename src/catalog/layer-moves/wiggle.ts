import { clamp01, type LayerMove, number } from '../types.ts'

const smooth = (x: number) => x * x * (3 - 2 * x)
export const wiggle: LayerMove = {
  id: 'wiggle', name: 'Wiggle', for: 'layer', tags: ['float', 'drift', 'alive', 'handheld', 'random', 'idle', 'shake'],
  description: 'Drifts around its place by chance, always the same way. Slow it floats, fast it shakes. It rests at both ends.',
  params: [number('x', 'Sideways (px)', 12, 0, 10000), number('y', 'Up and down (px)', 12, 0, 10000), number('rotation', 'Turn (degrees)', 2, 0, 360), number('scale', 'Size', 0, 0, 1),
    number('speed', 'Changes per second', 1.5, 0.01, 60), number('fade', 'Time to get going (s)', 0.3, 0, 60)],
  steady: true,
  evaluate({ time, duration, params, random }) {
    if (time <= 0 || time >= duration) return {}
    const strength = params.fade ? smooth(clamp01(Math.min(time, duration - time) / params.fade)) : 1
    const at = time * params.speed, n = Math.floor(at), part = smooth(at - n)
    /** Goes smoothly from one chance value to the next. */
    const drift = (key: string) => strength * (2 * (random(`${key}${n}`) * (1 - part) + random(`${key}${n + 1}`) * part) - 1), size = 1 + params.scale * drift('scale')
    return { x: params.x * drift('x'), y: params.y * drift('y'), rotation: params.rotation * drift('rotation'), scaleX: size, scaleY: size }
  },
}
