import type { Pt } from '../engine/render.ts'

/** A point of a drawn line. Its two handles are measured from the point; at 0, 0 the line is straight there. */
export type Knot = { x: number; y: number; in: Pt; out: Pt }
export type Part = { knots: Knot[]; closed: boolean }
export type Outline = Part[]

const NONE: Pt = [0, 0], CLOSE = 5
/** How many numbers follow each of CanvasKit's commands: move, line, quad, conic, cubic, close. */
const COUNTS = [2, 2, 4, 5, 6, 0]
export const corner = (x: number, y: number): Knot => ({ x, y, in: NONE, out: NONE })
const straight = (h: Pt) => Math.abs(h[0]) < 1e-3 && Math.abs(h[1]) < 1e-3

/** Reads CanvasKit's Path.toCmds(). Every curve becomes one with two handles. */
export function fromCmds(cmds: ArrayLike<number>): Outline {
  const out: Outline = []
  let part: Part | null = null
  for (let i = 0; i < cmds.length; ) {
    const verb = cmds[i]!, n = COUNTS[verb]!, a = Array.from({ length: n }, (_, k) => cmds[i + 1 + k]!)
    i += n + 1
    if (verb === 0 || !part) {
      if (verb === CLOSE) continue
      out.push((part = { knots: [corner(a[0]!, a[1]!)], closed: false }))
      if (verb === 0) continue
    }
    const from: Knot = part.knots.at(-1)!
    if (verb === CLOSE) {
      const first = part.knots[0]!
      part.closed = true
      // A line that has come back already does not need its first point twice.
      if (part.knots.length > 1 && Math.hypot(from.x - first.x, from.y - first.y) < 1e-2) first.in = part.knots.pop()!.in
      part = null
      continue
    }
    const [x, y] = verb === 3 ? [a[2]!, a[3]!] : [a[n - 2]!, a[n - 1]!], to = corner(x, y)
    if (verb === 4) {
      from.out = [a[0]! - from.x, a[1]! - from.y]
      to.in = [a[2]! - x, a[3]! - y]
    } else if (verb > 1) {
      // One control point with a weight: a quad has weight 1, a part of a circle less.
      const w = verb === 3 ? a[4]! : 1, k = (4 / 3) * (w / (1 + w))
      from.out = [(a[0]! - from.x) * k, (a[1]! - from.y) * k]
      to.in = [(a[0]! - x) * k, (a[1]! - y) * k]
    }
    part.knots.push(to)
  }
  return out.filter((p) => p.knots.length > 1)
}

/** How many numbers each letter of SVG path data takes. */
const TAKES: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 }
/** Reads SVG path data, up to the first thing that makes no sense. */
export function outlineOf(d: string): Outline {
  const cmds: number[] = [], number = /[\s,]*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)/iy, flag = /[\s,]*([01])/y, letter = /[\s,]*([a-z])/iy
  let i = 0, x = 0, y = 0, x0 = 0, y0 = 0, last = '', cx = 0, cy = 0
  const next = (r: RegExp) => {
    r.lastIndex = i
    const found = r.exec(d)
    if (found) i = r.lastIndex
    return found?.[1]
  }
  for (;;) {
    const given = next(letter), verb: string = given ?? (last === 'm' ? 'l' : last === 'M' ? 'L' : last), kind = verb.toLowerCase(), count = TAKES[kind]
    if (count === undefined || (!last && kind !== 'm') || (!given && kind === 'z')) break
    const a = Array.from({ length: count }, (_, n) => Number(next(kind === 'a' && (n === 3 || n === 4) ? flag : number)))
    if (a.some(Number.isNaN)) break
    const by = verb === kind ? [x, y] : [0, 0], p = (n: number): Pt => [a[n]! + by[0]!, a[n + 1]! + by[1]!], smooth = (of: string): Pt => (of.includes(last.toLowerCase()) ? [2 * x - cx, 2 * y - cy] : [x, y])
    let to: Pt = kind === 'h' ? [a[0]! + by[0]!, y] : kind === 'v' ? [x, a[0]! + by[1]!] : kind === 'z' ? [x0, y0] : p(count - 2), hand: Pt = to
    if (kind === 'm') [x0, y0] = to, cmds.push(0, ...to)
    else if (kind === 'z') cmds.push(CLOSE)
    else {
      // After a close without a move, the next line starts where the closed one did.
      if (last.toLowerCase() === 'z') cmds.push(0, x, y)
      if (kind === 'c') cmds.push(4, ...p(0), ...(hand = p(2)), ...to)
      else if (kind === 's') cmds.push(4, ...smooth('cs'), ...(hand = p(0)), ...to)
      else if (kind === 'q') cmds.push(2, ...(hand = p(0)), ...to)
      else if (kind === 't') cmds.push(2, ...(hand = smooth('qt')), ...to)
      else if (kind === 'a') cmds.push(...arc([x, y], a as Arc, to))
      else cmds.push(1, ...to)
    }
    ;[x, y] = to
    ;[cx, cy] = hand
    last = verb
  }
  return fromCmds(cmds)
}
type Arc = [rx: number, ry: number, turn: number, large: number, sweep: number, x: number, y: number]
/** An SVG arc as curves of at most a quarter turn. */
function arc([x1, y1]: Pt, [rx, ry, turn, large, sweep]: Arc, [x2, y2]: Pt): number[] {
  rx = Math.abs(rx)
  ry = Math.abs(ry)
  if (!rx || !ry || (x1 === x2 && y1 === y2)) return [1, x2, y2]
  const c = Math.cos((turn * Math.PI) / 180), s = Math.sin((turn * Math.PI) / 180), dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, u = (c * dx + s * dy) / rx, v = (c * dy - s * dx) / ry
  // Too small for the two points: it grows until it just reaches them.
  const need = u * u + v * v, grow = Math.max(1, Math.sqrt(need)), side = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, 1 / need - 1))
  rx *= grow
  ry *= grow
  const ux = u / grow, uy = v / grow, mx = side * uy, my = -side * ux
  const from = Math.atan2(uy - my, ux - mx), end = Math.atan2(-uy - my, -ux - mx), full = 2 * Math.PI
  let angle = (end - from) % full
  if (sweep && angle < 0) angle += full
  if (!sweep && angle > 0) angle -= full
  const steps = Math.max(1, Math.ceil(Math.abs(angle) / (Math.PI / 2) - 1e-6)), by = angle / steps, h = (4 / 3) * Math.tan(by / 4), midX = (x1 + x2) / 2, midY = (y1 + y2) / 2
  const at = (p: number, q: number): Pt => [midX + c * rx * (mx + p) - s * ry * (my + q), midY + s * rx * (mx + p) + c * ry * (my + q)]
  return Array.from({ length: steps }, (_, n) => {
    const a = from + n * by, b = a + by, [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)]
    return [4, ...at(ca - h * sa, sa + h * ca), ...at(cb + h * sb, sb - h * cb), ...(n === steps - 1 ? [x2, y2] : at(cb, sb))]
  }).flat()
}

const text = (v: number) => String(Number(v.toFixed(3)) + 0)
const at = (...v: number[]) => v.map(text).join(' ')
/** The outline as SVG path data. */
export function toPath(o: Outline): string {
  return o.map(({ knots, closed }) => {
    const piece = (a: Knot, b: Knot) => (straight(a.out) && straight(b.in) ? `L${at(b.x, b.y)}` : `C${at(a.x + a.out[0], a.y + a.out[1], b.x + b.in[0], b.y + b.in[1], b.x, b.y)}`)
    const first = knots[0]!, last = knots.at(-1)!, back = closed && !(straight(last.out) && straight(first.in)) ? piece(last, first) : ''
    return `M${at(first.x, first.y)}${knots.slice(1).map((k, i) => piece(knots[i]!, k)).join('')}${back}${closed ? 'Z' : ''}`
  }).join('')
}

/** The same outline with every point somewhere else. */
export const mapOutline = (o: Outline, to: (p: Pt) => Pt): Outline => o.map((part) => ({ ...part, knots: part.knots.map((k) => {
  const [x, y] = to([k.x, k.y]), handle = (h: Pt): Pt => {
    if (straight(h)) return NONE
    const [hx, hy] = to([k.x + h[0], k.y + h[1]])
    return [hx - x, hy - y]
  }
  return { x, y, in: handle(k.in), out: handle(k.out) }
}) }))

/** Where a curve through these four numbers turns back, between its ends. */
function turns(a: number, b: number, c: number, d: number): number[] {
  const p = d - a + 3 * (b - c), q = 2 * (a - 2 * b + c), r = b - a, inside = (t: number) => t > 0 && t < 1
  if (Math.abs(p) < 1e-9) return Math.abs(q) < 1e-9 ? [] : [-r / q].filter(inside)
  const root = q * q - 4 * p * r
  return root < 0 ? [] : [(-q + Math.sqrt(root)) / (2 * p), (-q - Math.sqrt(root)) / (2 * p)].filter(inside)
}
/** Left, top, right and bottom of the line itself, without its handles. */
export function bounds(o: Outline): [number, number, number, number] {
  const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const { knots, closed } of o) knots.forEach((a, i) => {
    const b = knots[i + 1] ?? (closed ? knots[0]! : a)
    for (const [n, p] of [[0, [a.x, a.x + a.out[0], b.x + b.in[0], b.x]], [1, [a.y, a.y + a.out[1], b.y + b.in[1], b.y]]] as const) {
      const [p0, p1, p2, p3] = p, on = b === a ? [p0] : [p0, p3, ...turns(p0, p1, p2, p3).map((t) => (1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t * t * p2 + t ** 3 * p3)]
      box[n] = Math.min(box[n]!, ...on)
      box[n + 2] = Math.max(box[n + 2]!, ...on)
    }
  })
  return box
}
/** The middle that a mask is scaled around: the engine measures it with the handles. */
export function maskMiddle(o: Outline): Pt {
  const all = o.flatMap((p) => p.knots.flatMap((k) => [[k.x, k.y], [k.x + k.in[0], k.y + k.in[1]], [k.x + k.out[0], k.y + k.out[1]]])), xs = all.map((p) => p[0]!), ys = all.map((p) => p[1]!)
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]
}
/** Moves the outline so that its box starts at 0, 0, as a shape layer needs it. x and y say where the box was. */
export function fitBox(o: Outline): { outline: Outline; x: number; y: number; width: number; height: number } {
  const [l, t, r, b] = bounds(o), tidy = (v: number) => Number(v.toFixed(3))
  return { outline: mapOutline(o, ([x, y]) => [x - l, y - t]), x: l, y: t, width: tidy(r - l), height: tidy(b - t) }
}

/** Corners from the top left clockwise. */
export const box = (l: number, t: number, r: number, b: number): Outline => [{ closed: true, knots: [corner(l, t), corner(r, t), corner(r, b), corner(l, b)] }]
export function oval(l: number, t: number, r: number, b: number): Outline {
  const cx = (l + r) / 2, cy = (t + b) / 2, h = ((r - l) / 2) * 0.5523, v = ((b - t) / 2) * 0.5523
  return [{ closed: true, knots: [{ x: cx, y: t, in: [-h, 0], out: [h, 0] }, { x: r, y: cy, in: [0, -v], out: [0, v] }, { x: cx, y: b, in: [h, 0], out: [-h, 0] }, { x: l, y: cy, in: [0, v], out: [0, -v] }] }]
}
/** Changes one point. */
export const withKnot = (o: Outline, [part, index]: [number, number], make: (k: Knot) => Knot): Outline =>
  o.map((p, i) => (i !== part ? p : { ...p, knots: p.knots.map((k, j) => (j === index ? make(k) : k)) }))
/** Takes one point away. A part needs two points, or three when it is closed. */
export function withoutKnot(o: Outline, [part, index]: [number, number]): Outline {
  const p = o[part]!
  return p.knots.length <= (p.closed ? 3 : 2) ? o : o.map((x) => (x === p ? { ...p, knots: p.knots.filter((_, j) => j !== index) } : x))
}
/** Turns a corner into a curve that runs along with its neighbours, or a curve into a corner. */
export function switchKnot(o: Outline, [part, index]: [number, number]): Outline {
  const { knots, closed } = o[part]!, n = knots.length, before = knots[index - 1] ?? (closed ? knots[n - 1]! : knots[index]!), after = knots[index + 1] ?? (closed ? knots[0]! : knots[index]!)
  return withKnot(o, [part, index], (k) => {
    if (!straight(k.in) || !straight(k.out)) return corner(k.x, k.y)
    const dx = (after.x - before.x) / 6, dy = (after.y - before.y) / 6
    return { ...k, in: [-dx, -dy], out: [dx, dy] }
  })
}
