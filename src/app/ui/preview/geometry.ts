import { allLayers, type Layer, lentLayers, type Project } from '../../../document/schema.ts'
import { type Mat, multiply, onPlane, project, translate } from '../../../engine/matrix.ts'
import type { Pt, Quad } from '../../../engine/render.ts'

export { onPlane }
/** Where a point of a flat layer lands on the frame. Null when it is behind the camera. */
export function flat(m: Mat, x: number, y: number): Pt | null {
  const [px, py, , w] = project(m, x, y)
  return w < 0.01 ? null : [px / w, py / w]
}
/** Turns a movement on the frame into x, y in the layer's parent. `at` is the layer's own x, y. */
export function toParent(parent: Mat, at: Pt, delta: Pt): Pt {
  const from = flat(parent, ...at), to = from && onPlane(parent, [from[0] + delta[0], from[1] + delta[1]])
  return to ? [to[0] - at[0], to[1] - at[1]] : [0, 0]
}
/** From a layer's own space, measured from its anchor, to the frame. */
export const ownPlace = (q: Quad): Mat => multiply(q.parent, translate(...q.at), q.turn)

const LEAST = 0.01
/** Corners 0 to 3 run from the top left clockwise, sides 4 to 7 from the top. Gives factors for the size, and how far the layer has to move along. */
export function resize(q: Quad, handle: number, to: Pt, o: { keepShape: boolean; fromCentre: boolean }): { scaleX: number; scaleY: number; x: number; y: number; z: number } {
  const [l, t, r, b] = q.box, cx = (l + r) / 2, cy = (t + b) / 2
  const [gx, gy] = [[l, t], [r, t], [r, b], [l, b], [cx, t], [r, cy], [cx, b], [l, cy]][handle] as Pt
  const fx = o.fromCentre ? cx : l + r - gx, fy = o.fromCentre ? cy : t + b - gy, at = onPlane(ownPlace(q), to) ?? [gx, gy]
  const [w, h] = [gx - fx, gy - fy], alongX = handle < 4 || handle % 2 === 1, alongY = handle < 4 || handle % 2 === 0
  let scaleX = alongX && w ? Math.max(LEAST, (at[0] - fx) / w) : 1, scaleY = alongY && h ? Math.max(LEAST, (at[1] - fy) / h) : 1
  if (o.keepShape) scaleX = scaleY = handle < 4 ? Math.max(LEAST, ((at[0] - fx) * w + (at[1] - fy) * h) / (w * w + h * h)) : alongX ? scaleX : scaleY
  // Everything grows from the anchor, so the point that should stay put has to be moved back.
  const [x, y, z] = project(q.turn, fx * (1 - scaleX), fy * (1 - scaleY))
  return { scaleX, scaleY, x, y, z }
}
/** Degrees to add to the rotation when the pointer goes round the anchor. */
export function turnBy(q: Quad, from: Pt, to: Pt): number {
  const angle = (p: Pt) => {
    const at = onPlane(q.parent, p) ?? q.at
    return Math.atan2(at[1] - q.at[1], at[0] - q.at[0])
  }
  const d = ((angle(to) - angle(from)) * 180) / Math.PI
  return d > 180 ? d - 360 : d < -180 ? d + 360 : d
}

type Corners = Pick<Quad, 'corners'>
export type Guide = { axis: 'x' | 'y'; at: number }
export const bounds = (list: Corners[]): [number, number, number, number] => {
  const all = list.flatMap((q) => q.corners)
  return [Math.min(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[0])), Math.max(...all.map((p) => p[1]))]
}
/** The small extra movement that puts an edge or the middle on a line of the frame or of another layer. */
export function snap(moving: Corners, others: Corners[], frame: [number, number], reach: number): { delta: Pt; guides: Guide[] } {
  const own = bounds([moving]), all = others.map((q) => bounds([q])), guides: Guide[] = []
  const delta = ([0, 1] as const).map((n) => {
    const lines = (b: number[]) => [b[n]!, (b[n]! + b[n + 2]!) / 2, b[n + 2]!]
    const targets = [...lines([-frame[0] / 2, -frame[1] / 2, frame[0] / 2, frame[1] / 2]), ...all.flatMap(lines)]
    const best = lines(own).flatMap((x) => targets.map((at) => ({ d: at - x, at }))).reduce((a, b) => (Math.abs(b.d) < Math.abs(a.d) - 1e-6 ? b : a))
    if (Math.abs(best.d) > reach) return 0
    guides.push({ axis: n ? 'y' : 'x', at: best.at })
    return best.d
  }) as Pt
  return { delta, guides }
}

export const inside = (q: Corners, [x, y]: Pt) => {
  const side = q.corners.map(([ax, ay], i) => {
    const [bx, by] = q.corners[(i + 1) % 4]!
    return (bx - ax) * (y - ay) - (by - ay) * (x - ax)
  })
  // Something without a size has no inside.
  return side.some((s) => s !== 0) && (side.every((s) => s >= 0) || side.every((s) => s <= 0))
}
const layersById = (p: Project) => new Map(allLayers(p).map((l) => [l.id, l] as const))
/** The groups around a layer, outermost first. */
export function groupsOf(p: Project, id: string, all: Map<string, Layer> = layersById(p)): string[] {
  const out: string[] = []
  for (let up = all.get(id)?.parent; up; up = all.get(up)?.parent) if (all.get(up)?.type === 'group') out.unshift(up)
  return out
}
/** What can be picked on the frame while the group `open` is open, from back to front: a group as a whole, and the contents of the ones you are in. */
export function pickable(quads: Quad[], p: Project, open: string | null): { quad: Quad; pick: string }[] {
  const all = layersById(p), within = open ? [...groupsOf(p, open, all), open] : []
  return quads.flatMap((quad) => {
    const l = all.get(quad.id)
    if (!l || l.type === 'group') return []
    const path = [...groupsOf(p, l.id, all), l.id]
    return path.some((id) => all.get(id)!.locked) ? [] : [{ quad, pick: path.find((id) => !within.includes(id))! }]
  })
}
const area = ({ corners: c }: Corners) => Math.abs(c.reduce((sum, [x, y], i) => sum + x * c[(i + 1) % 4]![1] - y * c[(i + 1) % 4]![0], 0)) / 2
/** The topmost layer at a point. Light, glows and see-through fills only tint what is under them, so they let a click through to something smaller. Particles and adjustment layers let it through to anything. A layer that only lends its shape to another one is not seen, and comes last. */
export function hit(quads: Quad[], at: Pt, p: Project, open: string | null): string | null {
  const all = layersById(p), lent = lentLayers([...all.values()]), found = pickable(quads, p, open).filter((x) => inside(x.quad, at)).reverse(), airy = (id: string) => ['particles', 'adjustment'].includes(all.get(id)!.type), solid = found.filter((x) => !airy(x.quad.id)), here = solid.length ? solid : found, seen = here.filter((x) => !lent.has(x.quad.id))
  const light = ({ quad }: { quad: Quad }) => {
    const l = all.get(quad.id)!
    return l.blend !== 'normal' || l.matte !== null || (l.type === 'shape' && /#[0-9a-f]{6}(?!ff)[0-9a-f]{2}"/i.test(JSON.stringify(l.fill)))
  }
  return (seen.find((x, i) => !light(x) || !seen.slice(i + 1).some((y) => !light(y) && area(y.quad) < area(x.quad))) ?? here[0])?.pick ?? null
}
