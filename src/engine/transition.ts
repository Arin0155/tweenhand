import { allTransitions, withDefaults } from '../catalog/index.ts'
import type { Transition } from '../catalog/types.ts'
import { type Fill, type Layer, lentLayers, type Project, projectDuration, type Scene, type ShapeLayer } from '../document/schema.ts'
import { applyEase, isKeyed, valueAt } from './animate.ts'
import type { Moment } from './layers.ts'
import { type Mat, multiply, rotate, scale, translate } from './matrix.ts'
import { EPS, isOn, motionOf, ownTime } from './motion.ts'

/** The scene playing at project time t, and the time within it. */
export function sceneAt(p: Project, t: number): { scene: Scene; index: number; t: number } | null {
  const last = projectDuration(p) - 1 / p.fps
  let left = Math.max(0, Math.min(t, last))
  for (const [index, scene] of p.scenes.entries()) {
    if (left < scene.duration - EPS || index === p.scenes.length - 1) return { scene, index, t: left }
    left = Math.max(0, left - scene.duration)
  }
  return null
}

/** A transition with its settings, or null when `check` has something to say about it. Then there is a plain cut. */
export function transitionOf(scene: Scene): { move: Transition; params: Record<string, unknown> } | null {
  const use = scene.transition, move = use && allTransitions.find((x) => x.id === use.type)
  if (!move) return null
  try {
    return { move, params: withDefaults(move.params, use.params) }
  } catch {
    return null
  }
}
type Now = { scene: Scene; t: number; next?: { scene: Scene; t: number; progress: number } }
/** The scenes on screen at t. `next` is there only during a transition. Times may lie outside the scene. */
export function scenesAt(p: Project, t: number): Now | null {
  const at = sceneAt(p, t)
  if (!at) return null
  for (const [scene, next, into] of [[at.scene, p.scenes[at.index + 1], at.t - at.scene.duration], [p.scenes[at.index - 1], at.scene, at.t]] as const) {
    if (!scene?.transition || !next || !transitionOf(scene)) continue
    // At most half of each scene, so that two transitions never meet.
    const half = Math.min(scene.transition.duration, scene.duration, next.duration) / 2, passed = (into + half) / (2 * half)
    if (passed > EPS && passed < 1 - EPS) return { scene, t: scene.duration + into, next: { scene: next, t: into, progress: Math.min(1, Math.max(0, applyEase(scene.transition.ease, passed, 2 * half))) } }
  }
  return { scene: at.scene, t: at.t }
}

/** The layers that a match move carries over, in the order in which the next scene paints them. */
export function carriedOver(scene: Scene, next: Scene): { from: Layer; to: Layer }[] {
  if (scene.transition?.type !== 'matchMove') return []
  const here = (s: Scene, id: string, t: number) => { const l = s.layers.find((x) => x.id === id); return l && l.type !== 'adjustment' && !l.hidden && isOn(s, l, t) && !lentLayers(s.layers).has(id) ? l : null }
  return scene.transition.pairs.flatMap((x) => { const from = here(scene, x.from, Infinity), to = here(next, x.to, 0); return from && to ? [{ from, to }] : [] })
    .sort((a, b) => next.layers.indexOf(a.to) - next.layers.indexOf(b.to))
}

/** A box on the frame: its middle, size, turn in degrees, and how far its lower edge is pushed sideways. */
export type Placed = { x: number; y: number; w: number; h: number; turn: number; slant: number }
export function placed([a, b, c, d]: [number, number][]): Placed {
  const [ux, uy] = [(b![0] - a![0] + c![0] - d![0]) / 2, (b![1] - a![1] + c![1] - d![1]) / 2], [vx, vy] = [(d![0] - a![0] + c![0] - b![0]) / 2, (d![1] - a![1] + c![1] - b![1]) / 2]
  const w = Math.hypot(ux, uy) || 1e-6
  return { x: (a![0] + b![0] + c![0] + d![0]) / 4, y: (a![1] + b![1] + c![1] + d![1]) / 4, w, h: (ux * vy - uy * vx) / w || 1e-6, turn: (Math.atan2(uy, ux) * 180) / Math.PI, slant: (ux * vx + uy * vy) / w }
}
const lerp = (a: number, b: number, q: number) => a + (b - a) * q
export const between = (a: Placed, b: Placed, q: number): Placed => ({
  x: lerp(a.x, b.x, q), y: lerp(a.y, b.y, q), w: lerp(a.w, b.w, q), h: lerp(a.h, b.h, q), slant: lerp(a.slant, b.slant, q),
  // The short way round.
  turn: a.turn + ((((b.turn - a.turn + 180) % 360) + 360) % 360 - 180) * q,
})
/** Turns a box of w by h that begins at 0,0 into its place on the frame. */
export function placeMatrix(o: Placed): Mat {
  const slant: Mat = [1, o.slant / o.h, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  return multiply(translate(o.x, o.y), rotate('z', o.turn), slant, translate(-o.w / 2, -o.h / 2))
}
/** The same, from a square of 1 by 1. */
export const squareMatrix = (o: Placed): Mat => multiply(placeMatrix(o), scale(o.w, o.h))

/** Everything animated in here at one moment. */
const still = (v: unknown, t: number): unknown =>
  Array.isArray(v) ? v.map((x) => still(x, t)) : typeof v !== 'object' || v === null ? v : isKeyed(v as never) ? valueAt(v as never, t) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, still(x, t)]))
function mix(a: unknown, b: unknown, q: number): unknown {
  if (Array.isArray(a) && Array.isArray(b)) return a.map((x, i) => mix(x, b[i], q))
  if (typeof a === 'number' && typeof b === 'number') return lerp(a, b, q)
  if (typeof a === 'string' && typeof b === 'string' && a[0] === '#' && b[0] === '#') return valueAt({ keys: [{ t: 0, v: a, ease: 'linear' }, { t: 1, v: b, ease: 'linear' }] }, q)
  if (typeof a === 'object' && typeof b === 'object' && a && b) return Object.fromEntries(Object.entries(a).map(([k, x]) => [k, k in b ? mix(x, (b as Record<string, unknown>)[k], q) : x]))
  return q < 0.5 ? a : b
}
/** Two fills with as many colours as each other, or null when there is no way between them. */
function alike(a: Fill | null, b: Fill | null): [Fill, Fill] | null {
  const spread = (one: Fill, like: Fill): Fill => (one.kind === 'solid' && like.kind !== 'solid' ? { ...like, stops: like.stops.map((s) => ({ ...s, color: one.color })) } : one)
  if (!a || !b) return null
  const [x, y] = [spread(a, b), spread(b, a)]
  return x.kind === y.kind && (x.kind === 'solid' || (y.kind !== 'solid' && x.stops.length === y.stops.length)) ? [x, y] : null
}
/** One shape on its way to another of its kind, `size` large, with everything that has a middle. Null when they are too different. */
export function shapeBetween(ma: Moment, a: Layer, A: Placed, mb: Moment, b: Layer, B: Placed, size: Placed, q: number): ShapeLayer | null {
  if (a.type !== 'shape' || b.type !== 'shape' || a.shape !== b.shape || a.shape === 'path' || a.blend !== b.blend) return null
  if ([a, b].some((l) => l.masks.length || l.matte) || a.effects.map((x) => x.effect).join() !== b.effects.map((x) => x.effect).join()) return null
  if ([motionOf(ma, a), motionOf(mb, b)].some((s) => s.trimStart !== 0 || s.trimEnd !== 1 || s.clip.join() !== '0,0,1,1')) return null
  const own = (m: Moment, l: ShapeLayer, on: Placed) => {
    const x = still(l, ownTime(m, l)) as ShapeLayer, k = Math.sqrt(Math.abs((on.w * on.h) / ((x.width as number) * (x.height as number) || 1)))
    return { ...x, radius: (x.radius as number) * k, stroke: x.stroke && { ...x.stroke, width: (x.stroke.width as number) * k } } as ShapeLayer
  }
  const x = own(ma, a, A), y = own(mb, b, B), fills = alike(x.fill, y.fill)
  if (!fills && (x.fill || y.fill)) return null
  const line = (one: ShapeLayer['stroke'], other: ShapeLayer['stroke']) => one ?? (other && { ...other, width: 0 })
  return { ...(mix({ ...x, fill: fills?.[0] ?? null, stroke: line(x.stroke, y.stroke) }, { ...y, fill: fills?.[1] ?? null, stroke: line(y.stroke, x.stroke) }, q) as ShapeLayer), id: a.id, width: size.w, height: size.h, start: a.start, end: a.end }
}
