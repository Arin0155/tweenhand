import { layerMoves, ranks } from '../catalog/index.ts'
import { EASES, withDefaults } from '../catalog/params.ts'
import type { LayerMove, LayerState } from '../catalog/types.ts'
import { type Ease, type Layer, lentLayers, type MoveUse, type Scene } from '../document/schema.ts'
import { applyEase, seeded, valueAt } from './animate.ts'
import { pushedPlace } from './bodies.ts'
import { cameraDistance, cameraMatrix, in3D, turnBack, type View, viewOf } from './camera.ts'
import { layerSize, type Moment } from './layers.ts'
import { type Mat, multiply, onPlane, project, rotate, scale, translate } from './matrix.ts'

/** A layer and its parents, outermost first. */
export function chain(scene: Scene, l: Layer): Layer[] {
  const out = [l]
  for (let p = l.parent; p; p = out[0]!.parent) out.unshift(scene.layers.find((x) => x.id === p)!)
  return out
}

/** Frame times such as 29/30 carry rounding error; without this a layer could appear one frame late. */
export const EPS = 1e-6
export const active = (l: Layer, t: number) => t >= l.start - EPS && t < l.end - EPS
/** During a transition a scene plays on before its start and after its end. Then what is there at its edge is there. */
export const isOn = (scene: Scene, l: Layer, t: number) => {
  const held = Math.min(Math.max(t, 0), scene.duration - 2 * EPS)
  return chain(scene, l).every((x) => active(x, held))
}

const NEUTRAL: LayerState = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, rotateX: 0, rotateY: 0, opacity: 1, blur: 0, trimStart: 0, trimEnd: 1, clip: [0, 0, 1, 1] }
type Turn = { move: LayerMove; use: MoveUse; owner: Layer; params: Record<string, any>; index: number; count: number; /** Scene time when it begins, and how long it takes for this one layer. */ from: number; each: number; ease: Ease | null }

const PRESS = layerMoves.find((x) => x.id === 'press')!
/** Which layers get pressed by the moves of others, and when. */
type Touch = { by: Layer; use: MoveUse; at: number }
const presses = new WeakMap<Scene, Map<string, Touch[]>>()
function touched(scene: Scene): Map<string, Touch[]> {
  let all = presses.get(scene)
  if (!all) {
    presses.set(scene, (all = new Map()))
    for (const by of scene.layers) for (const use of by.moves) {
      const move = layerMoves.find((x) => x.id === use.move)
      if (!move?.touches) continue
      let hit: { layer: string; at: number } | null = null
      try {
        hit = move.touches(withDefaults(move.params, use.params), use.duration)
      } catch {} // `check` reports it
      const at = by.start + use.at + (hit?.at ?? 0)
      // After a cursor was cut in two, only the part that is there at the click does it.
      if (hit && at >= by.start - 1e-6 && at < by.end - 1e-6) all.set(hit.layer, [...(all.get(hit.layer) ?? []), { by, use, at }])
    }
  }
  return all
}

const easeOf = (params: Record<string, any>): Ease => (params.ease === 'auto' ? EASES[params.direction === 'out' ? 'accelerate' : 'glide']! : typeof params.ease === 'string' ? EASES[params.ease]! : (params.ease ?? 'linear'))

/** The moves that act on a layer: its own, those that its group gives to each of its layers, and the press of a cursor. */
export function turnsOf(m: Moment, l: Layer): Turn[] {
  const group = l.parent ? m.scene.layers.find((x) => x.id === l.parent)! : null, out: Turn[] = []
  const add = (owner: Layer, use: MoveUse, given: boolean) => {
    const move = layerMoves.find((x) => x.id === use.move && x.for === 'layer')
    if (!move) return
    let params: Record<string, any>
    try {
      params = withDefaults(move.params, use.params)
    } catch {
      return // `check` reports it; a bad move must not stop the frame
    }
    if (move.children && owner.type !== 'group') return
    const shared = (move.children || params.each === 'children') && owner.type === 'group'
    if (shared !== given) return
    const from = owner.start + use.at, ease = easeOf(params)
    if (!given) return void out.push({ move, use, owner, params, index: 0, count: 1, from, each: use.duration, ease })
    const lent = lentLayers(m.scene.layers), all = m.scene.layers.filter((x) => x.parent === owner.id && !lent.has(x.id)), index = all.indexOf(l)
    if (index < 0) return
    const { rank, steps } = ranks(params.order, all.length, (i) => seeded(m.p.seed, use.seed ?? owner.id, use.id, 'order', i)), each = use.duration / (1 + steps * (1 - params.overlap))
    out.push({ move, use, owner, params, index, count: all.length, from: from + rank[index]! * each * (1 - params.overlap), each, ease })
  }
  for (const use of group?.moves ?? []) add(group!, use, true)
  for (const use of l.moves) add(l, use, false)
  for (const { by, use, at } of touched(m.scene).get(l.id) ?? []) out.push({ move: PRESS, use, owner: by, params: withDefaults(PRESS.params, {}), index: 0, count: 1, from: at, each: 1, ease: null })
  return out.sort((a, b) => a.from - b.from)
}
/** When its moves or physics change something about a layer, in scene time. */
export function busy(m: Moment, l: Layer): [number, number][] {
  const { physics } = m.scene, moves = turnsOf(m, l).map((x): [number, number] => [x.from, x.from + x.each + (x.move.after?.(x.params) ?? 0)])
  return physics && l.body?.type === 'loose' ? [...moves, [physics.at, physics.at + physics.duration]] : moves
}

/** Which layers a layer goes by, directly or through others: its parents, and the ones that its moves name. */
const known = new WeakMap<Scene, Map<string, Set<string>>>()
function goesBy(scene: Scene, id: string): Set<string> {
  let all = known.get(scene)
  if (!all) known.set(scene, (all = new Map()))
  let found = all.get(id)
  if (!found) {
    all.set(id, (found = new Set()))
    const wait = [id]
    for (let next = wait.pop(); next !== undefined; next = wait.pop()) {
      const l = scene.layers.find((x) => x.id === next)
      if (!l) continue
      const named = l.moves.flatMap((use) => layerMoves.find((x) => x.id === use.move)?.params.filter((p) => p.type === 'layer').map((p) => use.params[p.name]) ?? [])
      for (const x of [l.parent, ...named]) if (typeof x === 'string' && !found.has(x)) found.add(x), wait.push(x)
    }
  }
  return found
}

/** Where a point of another layer is, in the space of the layer that asks. */
function whereIs(m: Moment, asks: Layer, id: string, point?: [number, number]): { x: number; y: number } | null {
  const l = m.scene.layers.find((x) => x.id === id)
  if (!l || l === asks || goesBy(m.scene, id).has(asks.id)) return null
  const lens = (all: Layer[]) => (in3D(all) ? [cameraMatrix(m.p, evaluateCamera(m))] : [])
  let [x, y] = [0, 0]
  if (point) {
    const [x0, y0, x1, y1] = boxOf(m, l, asks)
    ;[x, y] = [x0 + (x1 - x0) * point[0], y0 + (y1 - y0) * point[1]]
  }
  const [X, Y, , w] = project(multiply(...lens(chain(m.scene, l)), ...chain(m.scene, l).map((x) => placeOf(m, x))), x, y), all = chain(m.scene, asks)
  if (w < 0.01) return null
  const parents = all.slice(0, -1), depth = translate(0, 0, valueAt(asks.transform.z, m.t - asks.start))
  const at = onPlane(multiply(...lens(all), ...parents.map((x) => placeOf(m, x)), depth), [X / w, Y / w])
  return at && { x: at[0], y: at[1] }
}

// Layers that follow each other in a row ask for the same few moments over and over.
const states = new WeakMap<Scene, Map<string, LayerState>>()
/** What all moves of a layer do to it together, `t` seconds into its scene. */
export function motionOf(m: Moment, l: Layer, t = m.t): LayerState {
  const turns = turnsOf(m, l)
  if (!turns.length) return NEUTRAL
  let made = states.get(m.scene)
  if (!made) states.set(m.scene, (made = new Map()))
  const key = `${l.id} ${t} ${m.p.seed} ${m.p.width} ${m.plain ?? ''} ${m.free ?? ''}`, old = made.get(key)
  if (old) return old
  const out: LayerState = { ...NEUTRAL, clip: [...NEUTRAL.clip] }, keys = ownTime(m, l, t), [x, y] = [valueAt(l.transform.x, keys), valueAt(l.transform.y, keys)]
  for (const { move, use, owner, params, index, count, from, each, ease } of turns) {
    const time = t - from, passed = time / each, part = passed / (move.share ?? 1), back = params.direction === 'out'
    const raw = applyEase(ease ?? 'linear', part > 1 - 1e-6 ? 1 : part, each * (move.share ?? 1))
    const s = move.evaluate({
      progress: back ? 1 - raw : raw, overall: Math.min(1, Math.max(0, passed)), time, duration: each, index, count, params, hasLine: l.type === 'shape' && !!l.stroke, own: { x: x + out.x, y: y + out.y },
      random: (k) => seeded(m.p.seed, use.seed ?? owner.id, use.id, k, index), whereIs: (id, at, point) => whereIs({ ...m, t: from + at }, l, id, point),
    })
    for (const k of ['x', 'y', 'rotation', 'rotateX', 'rotateY'] as const) out[k] += s[k] ?? 0
    for (const k of ['scaleX', 'scaleY', 'opacity'] as const) out[k] *= s[k] ?? 1
    out.blur = Math.hypot(out.blur, s.blur ?? 0)
    const { trimStart, trimEnd } = out, long = trimEnd - trimStart
    out.trimStart = trimStart + long * (s.trimStart ?? 0)
    out.trimEnd = trimStart + long * (s.trimEnd ?? 1)
    if (s.clip) out.clip = [Math.max(out.clip[0], s.clip[0]), Math.max(out.clip[1], s.clip[1]), Math.min(out.clip[2], s.clip[2]), Math.min(out.clip[3], s.clip[3])]
  }
  if (made.size > 5000) made.clear()
  made.set(key, out)
  return out
}

/** The time that a layer's keyframes are at, in seconds from its start. A loop turns it back. */
export function ownTime(m: Moment, l: Layer, t = m.t): number {
  let own = t - l.start
  for (const { move, params, from, each } of turnsOf(m, l)) if (move.time && t >= from && t < from + each) own = move.time(t - from, params)
  return own
}

/** A layer's rotation, tilt and scale with its moves, without its place. */
export function turnOf(m: Moment, l: Layer): Mat {
  const s = motionOf(m, l), own = ownTime(m, l), v = (k: keyof Layer['transform']) => valueAt(l.transform[k], own)
  const turn = multiply(rotate('z', v('rotation') + s.rotation), rotate('y', v('rotateY') + s.rotateY), rotate('x', v('rotateX') + s.rotateX), scale(v('scaleX') * s.scaleX, v('scaleY') * s.scaleY))
  // A flat layer has no camera in front of it, so a move that turns it in space brings its own.
  return (s.rotateX || s.rotateY) && !in3D(chain(m.scene, l)) ? multiply([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 1 / cameraDistance(m.p), 1], turn) : turn
}
/** From a layer's anchor to the space of its parent, with its moves and what physics does to it. */
export function placeOf(m: Moment, l: Layer): Mat {
  const pushed = pushedPlace(m, l)
  if (pushed) return pushed
  const s = motionOf(m, l), own = ownTime(m, l), { x, y, z } = l.transform
  return multiply(translate(valueAt(x, own) + s.x, valueAt(y, own) + s.y, valueAt(z, own)), turnOf(m, l))
}

/** From a layer's anchor to the top left of its box. */
export function offset(m: Moment, l: Layer): Mat {
  const own = ownTime(m, l), [w, h] = layerSize(m, l, own)
  return translate(-valueAt(l.transform.anchorX, own) * w, -valueAt(l.transform.anchorY, own) * h)
}
type Box = [left: number, top: number, right: number, bottom: number]
/** Left, top, right, bottom of everything in a group, measured in the group's own space. */
function groupBox(m: Moment, group: Layer, asks?: Layer): Box | null {
  const points = m.scene.layers.flatMap((l) => {
    const all = chain(m.scene, l), n = all.indexOf(group)
    if (n < 0 || l.type === 'group' || !isOn(m.scene, l, m.t) || (asks && (l === asks || goesBy(m.scene, l.id).has(asks.id)))) return []
    const place = multiply(...all.slice(n + 1).map((x) => placeOf(m, x)), offset(m, l)), [w, h] = layerSize(m, l, ownTime(m, l))
    return [[0, 0], [w, 0], [w, h], [0, h]].map(([x, y]) => project(place, x!, y!))
  })
  if (!points.length) return null
  const xs = points.map((q) => q[0] / q[3]), ys = points.map((q) => q[1] / q[3])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}
/** The box of a layer or a group, measured from its anchor. A layer that asks from inside a group is left out of it. */
export function boxOf(m: Moment, l: Layer, asks?: Layer): Box {
  if (l.type === 'group') return groupBox(m, l, asks) ?? [0, 0, 0, 0]
  const at = offset(m, l), [w, h] = layerSize(m, l, ownTime(m, l))
  return [at[3]!, at[7]!, at[3]! + w, at[7]! + h]
}

const views = new WeakMap<Scene, Map<string, View>>()
/** The camera of the scene, with its moves. */
export function evaluateCamera(m: Moment, t = m.t): View {
  const cam = m.scene.camera, plain = viewOf(cam, t)
  if (m.plain || !cam.moves.length) return plain
  let made = views.get(m.scene)
  if (!made) views.set(m.scene, (made = new Map()))
  const key = `${t} ${m.p.seed} ${m.p.width} ${m.p.height}`, old = made.get(key)
  if (old) return old
  let now = plain
  for (const use of cam.moves.toSorted((a, b) => a.at - b.at)) {
    const move = layerMoves.find((x) => x.id === use.move && x.for === 'camera')
    if (!move || t <= use.at) continue
    let params: Record<string, any>
    try {
      params = withDefaults(move.params, use.params)
    } catch {
      continue // `check` reports it
    }
    const passed = (t - use.at) / use.duration, ease: Ease = params.ease === 'auto' ? EASES.smooth! : typeof params.ease === 'string' ? EASES[params.ease]! : params.ease
    const p = applyEase(ease, passed > 1 - 1e-6 ? 1 : passed, use.duration), to = params.back ? plain : facing({ ...m, t, plain: true }, now, params.to, params.fill)
    if (!to) continue
    const zoom = now.zoom * (to.zoom / now.zoom) ** p
    // Measured on the frame the way is even: while the zoom grows, the same step looks larger.
    const way = Math.abs(to.zoom / now.zoom - 1) < 1e-6 ? p : (1 / now.zoom - 1 / zoom) / (1 / now.zoom - 1 / to.zoom)
    now = { ...now, x: now.x + (to.x - now.x) * way, y: now.y + (to.y - now.y) * way, zoom }
  }
  if (made.size > 5000) made.clear()
  made.set(key, now)
  return now
}
/** The camera moved until a layer is in the middle and fills a part of the frame. Null when it cannot be. */
function facing(m: Moment, cam: View, id: string, fill: number): View | null {
  const l = m.scene.layers.find((x) => x.id === id), all = l && chain(m.scene, l)
  if (!l || !in3D(all!)) return null
  const [x0, y0, x1, y1] = boxOf(m, l), place = multiply(...all!.map((x) => placeOf(m, x))), [cx, cy, cz] = project(place, (x0 + x1) / 2, (y0 + y1) / 2), r = turnBack(cam)
  // The way from the camera to the layer's middle, seen by the turned camera, has to have no sideways part.
  const at = onPlane([r[0]!, r[1]!, 0, r[2]! * cz, r[4]!, r[5]!, 0, r[6]! * cz, 0, 0, 0, 0, 0, 0, 0, 1], [0, 0])
  if (!at) return null
  const next = { ...cam, x: cx - at[0], y: cy - at[1], zoom: 1 }, lens = multiply(cameraMatrix(m.p, next), place)
  const points = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => project(lens, x!, y!))
  if (points.some((q) => q[3] < 0.01)) return null
  const xs = points.map((q) => q[0] / q[3]), ys = points.map((q) => q[1] / q[3]), size = Math.max((Math.max(...xs) - Math.min(...xs)) / m.p.width, (Math.max(...ys) - Math.min(...ys)) / m.p.height)
  return size > 1e-6 ? { ...next, zoom: fill / size } : null
}

/** The group that a layer is drawn in, which can be further up than its parent. */
export const groupOf = (scene: Scene, l: Layer) => chain(scene, l).slice(0, -1).findLast((x) => x.type === 'group') ?? null
