import { type Effect, number } from '../types.ts'
import { drawBlurred, smear } from './helpers.ts'

export const blur: Effect = {
  id: 'blur', name: 'Blur', tags: ['soft', 'focus', 'background'], description: 'Even, soft blur. Animate the amount for focus pulls.',
  reach: (p) => p.amount * 1.6,
  params: [number('amount', 'Amount (px)', 20, 0, 400)],
  draw: (x, p) => drawBlurred(x, x.image, p.amount),
}
export const directionalBlur: Effect = {
  id: 'directionalBlur', name: 'Directional blur', tags: ['speed', 'motion', 'streak', 'fast'], description: 'Streaks the picture along one angle. Sells fast moves and whip pans.',
  reach: (p) => p.length / 2,
  params: [number('length', 'Length (px)', 60, 0, 2000), number('angle', 'Angle (degrees)', 0, -360, 360)],
  draw(x, p) {
    const a = (p.angle * Math.PI) / 180, dx = Math.cos(a) * p.length * x.k, dy = Math.sin(a) * p.length * x.k
    smear(x, Math.min(8, Math.ceil(Math.log2(p.length * x.k + 1))), (c, step, side) => c.translate(dx * step * side, dy * step * side))
  },
}
export const zoomBlur: Effect = {
  id: 'zoomBlur', name: 'Zoom blur', tags: ['speed', 'impact', 'radial', 'transition'], description: 'Streaks outward from a point. Strong on scene changes and impacts.',
  reach: (p, w, h) => (Math.exp(p.amount / 2) - 1) * 1.5 * Math.hypot(w, h),
  params: [number('amount', 'Amount', 0.2, 0, 2), number('centerX', 'Centre across (0 to 1)', 0.5, -1, 2), number('centerY', 'Centre down (0 to 1)', 0.5, -1, 2)],
  draw(x, p) {
    const cx = p.centerX * x.w, cy = p.centerY * x.h
    smear(x, p.amount > 0 ? 6 : 0, (c, step, side) => {
      const k = Math.exp(p.amount * step * side)
      c.translate(cx, cy)
      c.scale(k, k)
      c.translate(-cx, -cy)
    })
  },
}
