import type { Anim, Ease } from '../../../document/schema.ts'
import { isKeyed, valueAt } from '../../../engine/animate.ts'
import type { Pt } from '../../../engine/render.ts'

export type KeyList = { keys: { t: number; v: number; ease: Ease }[] }
const clamp = (v: number) => Math.min(1, Math.max(0, v))

/** The curve as points of time and value. Between them lie the keyframes themselves, and a jump gets a point on both of its sides. */
export function curvePoints(a: Anim<number>, from: number, to: number, steps: number): Pt[] {
  const times = Array.from({ length: steps + 1 }, (_, i) => from + ((to - from) * i) / steps)
  if (isKeyed(a)) a.keys.forEach((k, i) => k.t > from && k.t < to && times.push(...(a.keys[i - 1]?.ease === 'hold' ? [k.t - 1e-7] : []), k.t))
  return times.sort((x, y) => x - y).map((t) => [t, valueAt(a, t)])
}
/** The two points that bend the curve after keyframe i. Null when its easing has none. */
export function handles(a: KeyList, i: number): { out: Pt; in: Pt } | null {
  const from = a.keys[i], to = a.keys[i + 1]
  if (!from || !to || typeof from.ease === 'string' || !('bezier' in from.ease)) return null
  const [x1, y1, x2, y2] = from.ease.bezier, dt = to.t - from.t, dv = to.v - from.v
  return { out: [from.t + x1 * dt, from.v + y1 * dv], in: [from.t + x2 * dt, from.v + y2 * dv] }
}
/** The easing that puts those two points there. */
export function easeFrom(a: KeyList, i: number, out: Pt, inn: Pt): Ease {
  const from = a.keys[i]!, to = a.keys[i + 1]!, dt = to.t - from.t, dv = to.v - from.v, old = typeof from.ease === 'object' && 'bezier' in from.ease ? from.ease.bezier : [0, 0, 1, 1]
  // Where nothing changes, up and down mean nothing.
  const y = (v: number, was: number) => (Math.abs(dv) < 1e-9 ? was : (v - from.v) / dv)
  return { bezier: [clamp((out[0] - from.t) / dt), y(out[1], old[1]!), clamp((inn[0] - from.t) / dt), y(inn[1], old[3]!)] }
}
