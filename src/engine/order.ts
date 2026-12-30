import { type Mat, project } from './matrix.ts'

type Point = [number, number, number]
type Flat = { at: number; corners: Point[]; middle: number; normal: Point; /** How far its plane is from the camera. */ away: number }
/** How many units one step of depth counts for, so that depth and pixels are alike. */
const DEEP = 1000, NEAR = 0.05
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/** Across, down and depth, each before the perspective: a space with straight planes, and with the camera at 0, 0, 0. */
function flat(place: Mat, [w, h]: [number, number], at: number): Flat {
  const corners = [[0, 0], [w, 0], [w, h], [0, h]].map(([x, y]): Point => {
    const q = project(place, x!, y!)
    return [q[0], q[1], q[3] * DEEP]
  })
  const [a, b, , d] = corners as [Point, Point, Point, Point], u = b.map((v, i) => v - a[i]!) as Point, v = d.map((x, i) => x - a[i]!) as Point
  const n: Point = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], long = Math.hypot(...n), normal: Point = long > 1e-9 ? [n[0] / long, n[1] / long, n[2] / long] : [0, 0, 0]
  return { at, corners, middle: corners.reduce((s, q) => s + q[2], 0) / 4, normal, away: dot(normal, a) }
}
/** 1 when all of `a` is on the camera's side of the plane of `b`, -1 when it is on the other, 0 when it is in the plane, null when it crosses or the plane is seen from its edge. */
function side(a: Flat, b: Flat): 1 | -1 | 0 | null {
  if (Math.abs(b.away) < NEAR) return null
  let min = Infinity, max = -Infinity
  for (const q of a.corners) {
    const d = (b.away - dot(b.normal, q)) * Math.sign(b.away)
    if (d < min) min = d
    if (d > max) max = d
  }
  if (min > -NEAR && max < NEAR) return 0
  return min > -NEAR ? 1 : max < NEAR ? -1 : null
}
/** Above 0 when `a` is nearer than `b`, 0 when neither has to come first. */
function nearer(a: Flat, b: Flat): number {
  const one = side(a, b), other = side(b, a)
  if (one === 0 || other === 0) return 0
  if (one && (other === null || other === -one)) return one
  if (other && one === null) return -other
  return b.middle - a.middle
}

/** Far to near. Things in one plane keep their order. */
export function inOrder<T>(items: { item: T; place: Mat; size: [number, number] }[]): T[] {
  if (items.length < 2) return items.map((x) => x.item)
  const all = items.map((x, i) => flat(x.place, x.size, i)), level = all.every((x) => x.corners.every((q) => Math.abs(q[2] - x.middle) < NEAR))
  // Everything faces the camera, so depth is all there is to it.
  if (level) return all.sort((a, b) => (Math.abs(a.middle - b.middle) < NEAR ? a.at - b.at : b.middle - a.middle)).map((x) => items[x.at]!.item)
  // For each one, how many further ones still have to be drawn, and which nearer ones wait for it.
  const waits = all.map(() => 0), over: number[][] = all.map(() => [])
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const n = nearer(all[i]!, all[j]!)
    if (n > 0) waits[i]!++, over[j]!.push(i)
    else if (n < 0) waits[j]!++, over[i]!.push(j)
  }
  const left = new Set(all.keys()), out: T[] = []
  while (left.size) {
    let next = -1
    for (const i of left) if (waits[i] === 0) { next = i; break }
    // They lie over each other in a circle: the one whose middle is furthest goes first.
    if (next < 0) for (const i of left) if (next < 0 || all[i]!.middle > all[next]!.middle) next = i
    left.delete(next)
    for (const i of over[next]!) waits[i]!--
    out.push(items[next]!.item)
  }
  return out
}
