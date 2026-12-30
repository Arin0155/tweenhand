import type { Pt } from '../engine/render.ts'
import { bounds, corner, type Knot, type Outline, outlineOf, type Part, toPath } from './outline.ts'

const mixed = (a: number, b: number, p: number) => a + (b - a) * p
const middle = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
/** The pieces between the points of a part. */
const sides = ({ knots, closed }: Part): [Knot, Knot][] => knots.slice(0, closed ? undefined : -1).map((k, i) => [k, knots[(i + 1) % knots.length]!])
/** Puts a point halfway into the longest piece until there are `count`. The line stays as it is. */
function withPoints(part: Part, count: number): Part {
  let knots = part.knots
  while (knots.length < count) {
    const long = sides({ ...part, knots }).map(([a, b]) => Math.hypot(b.x - a.x, b.y - a.y) + Math.hypot(...a.out) + Math.hypot(...b.in)), i = long.indexOf(Math.max(...long)), a = knots[i]!, next = (i + 1) % knots.length, b = knots[next]!
    const p1: Pt = [a.x + a.out[0], a.y + a.out[1]], p2: Pt = [b.x + b.in[0], b.y + b.in[1]], q0 = middle([a.x, a.y], p1), q1 = middle(p1, p2), q2 = middle(p2, [b.x, b.y]), r0 = middle(q0, q1), r1 = middle(q1, q2), [x, y] = middle(r0, r1)
    const bent = Math.hypot(...a.out) + Math.hypot(...b.in) > 0, half = (h: Pt): Pt => [h[0] / 2, h[1] / 2]
    const list = knots.with(i, { ...a, out: half(a.out) })
    list[next] = { ...list[next]!, in: half(b.in) }
    list.splice(i + 1, 0, bent ? { x, y, in: [r0[0] - x, r0[1] - y], out: [r1[0] - x, r1[1] - y] } : corner(x, y))
    knots = list
  }
  return { ...part, knots }
}
const opened = (p: Part): Part => (p.closed ? { closed: false, knots: [...p.knots.with(0, { ...p.knots[0]!, in: [0, 0] }), { ...p.knots[0]!, out: [0, 0] }] } : p)
const backwards = (p: Part): Part => ({ ...p, knots: p.knots.toReversed().map((k) => ({ ...k, in: k.out, out: k.in })) })
const area = (p?: Part) => sides({ knots: p?.knots ?? [], closed: true }).reduce((s, [a, b]) => s + a.x * b.y - b.x * a.y, 0)
const point = (p: Part): Part => {
  const [l, t, r, b] = bounds([p])
  return { ...p, knots: p.knots.map(() => corner((l + r) / 2, (t + b) / 2)) }
}
/** Begins a closed part at the point that keeps the way of all points shortest. */
function turned(a: Part, b: Part): Part {
  const n = b.knots.length, [al, at] = bounds([a]), [bl, bt] = bounds([b])
  const way = (by: number) => a.knots.reduce((s, k, i) => s + (k.x - al - b.knots[(i + by) % n]!.x + bl) ** 2 + (k.y - at - b.knots[(i + by) % n]!.y + bt) ** 2, 0)
  let best = 0, least = way(0)
  for (let i = 1; i < n; i++) {
    const long = way(i)
    if (long < least - 1e-6) [best, least] = [i, long]
  }
  return { ...b, knots: [...b.knots.slice(best), ...b.knots.slice(0, best)] }
}
/** Two outlines with the same parts and the same number of points in each. */
function matched(a: Outline, b: Outline): [Outline, Outline] {
  // Holes run against their outside, so either every part turns round or none.
  if (area(a[0]) * area(b[0]) < 0) b = b.map(backwards)
  const pairs = Array.from({ length: Math.max(a.length, b.length) }, (_, i): [Part, Part] => {
    let x = a[i] ?? point(b[i]!), y = b[i] ?? point(a[i]!)
    if (x.closed !== y.closed) [x, y] = [opened(x), opened(y)]
    const count = Math.max(x.knots.length, y.knots.length)
    ;[x, y] = [withPoints(x, count), withPoints(y, count)]
    return [x, x.closed ? turned(x, y) : y]
  })
  return [pairs.map((x) => x[0]), pairs.map((x) => x[1])]
}

// Reading and matching two outlines takes longer than drawing them, and an animation asks for the same two many times a frame.
const known = new Map<string, [Outline, Outline] | null>()
function pairOf(from: string, to: string) {
  const key = `${from}|${to}`
  let found = known.get(key)
  if (found === undefined) {
    const a = outlineOf(from), b = outlineOf(to)
    if (known.size > 60) known.clear()
    known.set(key, (found = a.length && b.length ? matched(a, b) : null))
  }
  return found
}
/** The path on the way from one path to another. A spring may go past either end. */
export function mixPath(from: string, to: string, p: number): string {
  if (p === 0 || from === to) return from
  if (p === 1) return to
  const pair = pairOf(from, to)
  if (!pair) return p < 0.5 ? from : to
  const mix = (a: Pt, b: Pt): Pt => [mixed(a[0], b[0], p), mixed(a[1], b[1], p)]
  return toPath(pair[0].map((part, i) => ({ ...part, knots: part.knots.map((k, j) => {
    const o = pair[1][i]!.knots[j]!
    return { x: mixed(k.x, o.x, p), y: mixed(k.y, o.y, p), in: mix(k.in, o.in), out: mix(k.out, o.out) }
  }) })))
}
