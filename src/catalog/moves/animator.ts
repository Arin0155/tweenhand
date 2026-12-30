import { clamp01, type Move, number } from '../types.ts'

export const animator: Move = {
  id: 'animator', name: 'Own letter animation', tags: ['custom', 'animator', 'per letter', 'mix', 'position', 'rotation', 'tracking', 'after effects'],
  description: 'Your own mix: how each letter, word or line looks before it comes to rest. Set only what you need.',
  params: [
    number('x', 'Sideways (px)', 0, -10000, 10000), number('y', 'Up or down (px)', 40, -10000, 10000), number('scale', 'Size', 1, 0, 20), number('rotation', 'Rotation (degrees)', 0, -3600, 3600),
    number('skew', 'Slant (degrees)', 0, -80, 80), number('opacity', 'Opacity', 0, 0, 1), number('blur', 'Blur (px)', 0, 0, 500), number('tracking', 'Room after each one (px)', 0, -1000, 1000),
    { name: 'color', label: 'Colour', type: 'color', default: null },
  ],
  evaluate({ progress, params: p }) {
    const left = 1 - progress
    return {
      x: p.x * left, y: p.y * left, scale: Math.max(0, 1 + (p.scale - 1) * left), rotation: p.rotation * left, skewX: p.skew * left, blur: Math.max(0, p.blur * left), tracking: p.tracking * left,
      opacity: p.opacity + (1 - p.opacity) * clamp01(progress), color: p.color && left > 0 ? { to: p.color, amount: clamp01(left), passing: true } : null,
    }
  },
}
