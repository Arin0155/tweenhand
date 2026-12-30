import { evaluateMoves } from '../../src/catalog/index.ts'
import type { TextLayer } from '../../src/document/schema.ts'
import { type Box, STEP, simulateDrop, type Track } from '../../src/engine/physics.ts'
import { renderFrame } from '../../src/engine/render.ts'
import { layoutText } from '../../src/engine/text.ts'
import { matchReference, maxDiff, scene, testEngine } from '../helpers/image.ts'

const e = await testEngine()
const W = 640, H = 360
const make = (params: object = {}, moves = true) =>
  scene([{ type: 'text', text: 'Drop it', font: 'Arimo', size: 90, moves: moves ? [{ id: 'm', move: 'physicsDrop', duration: 3, params }] : [] }], { width: W, height: H, duration: 5 })
const layer = (p: ReturnType<typeof make>) => p.scenes[0]!.layers[0] as TextLayer
const boxes: Box[] = Array.from({ length: 8 }, (_, i) => ({ cx: 60 * i, cy: 0, hw: 24, hh: 30 + (i % 3) * 8 }))
const FLOOR = 100
const options = { gravity: 3200, bounce: 0.35, friction: 0.5, spin: 160, floor: FLOOR, height: 700, spread: 500 }
const drop = () => simulateDrop(boxes, options, 4, (i, k) => ((i * 7 + k.length * 3) % 10) / 10)
/** Corners of a box at the end of its track. */
const corners = (b: Box, t: Track) => {
  const n = t.x.length - 1, a = (t.rotation[n]! * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a)
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [b.cx + t.x[n]! + x! * b.hw * c - y! * b.hh * s, b.cy + t.y[n]! + x! * b.hw * s + y! * b.hh * c] as const)
}
/** How deep two boxes sit inside each other; 0 or less means apart. */
const depth = (a: ReturnType<typeof corners>, b: typeof a) =>
  Math.min(...[a, b].flatMap((q) => [0, 1].map((i) => {
    const [p, r] = [q[i]!, q[i + 1]!], len = Math.hypot(r[0] - p[0], r[1] - p[1]), n = [(r[1] - p[1]) / len, (p[0] - r[0]) / len]
    const on = (w: typeof a) => w.map(([x, y]) => x * n[0]! + y * n[1]!)
    return Math.min(Math.max(...on(a)), Math.max(...on(b))) - Math.max(Math.min(...on(a)), Math.min(...on(b)))
  })))

test('two simulations give identical tracks', () => expect(drop()).toEqual(drop()))
test('t=2 gives the same frame directly and after rendering 0..2', () => {
  const p = make(), direct = renderFrame(e, '', p, 2)
  for (let i = 0; i < 20; i++) renderFrame(e, '', p, i / 10)
  expect(maxDiff(direct, renderFrame(e, '', p, 2))).toBe(0)
})
test('no letter ends below the floor', () => {
  drop().forEach((t, i) => expect(Math.max(...corners(boxes[i]!, t).map((c) => c[1]))).toBeLessThan(FLOOR + 1.5))
})
test('letters fall at first and are at rest at the end', () => {
  for (const x of drop()) {
    const y = x.y, end = y.length - 1
    expect(y[0]!).toBeLessThan(y[end]!)
    expect(Math.abs(y[end]! - y[end - Math.round(0.2 / STEP)]!)).toBeLessThan(2)
  }
})
test('letters do not overlap at rest', () => {
  const all = drop().map((t, i) => corners(boxes[i]!, t))
  all.forEach((a, i) => all.slice(i + 1).forEach((b) => expect(depth(a, b)).toBeLessThan(2)))
})
test('with settle on, the final frame equals the plain layer', () => {
  expect(maxDiff(renderFrame(e, '', make({ settle: true }), 3), renderFrame(e, '', make({}, false), 3))).toBe(0)
  expect(maxDiff(renderFrame(e, '', make({ settle: false }), 3), renderFrame(e, '', make({}, false), 3))).toBeGreaterThan(100)
})
test('without settle the letters stay where they landed', () => {
  const p = make({ settle: false })
  expect(maxDiff(renderFrame(e, '', p, 3.2), renderFrame(e, '', p, 4.5))).toBe(0)
})
test('empty text and a very long line do not crash', () => {
  for (const text of ['', 'word '.repeat(60)]) {
    const p = make()
    layer(p).text = text
    expect(evaluateMoves(layer(p), layoutText(e, '', p, layer(p), 0), 1, 1).every((s) => !s.matrix || s.matrix.every(Number.isFinite))).toBe(true)
  }
})
test.each([15, 40, 90])('physicsDrop matches its reference image at %s%%', (pct) => {
  matchReference(e, `physicsDrop-${pct}`, renderFrame(e, '', make(), (3 * pct) / 100), W, H)
})
