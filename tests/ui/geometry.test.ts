import { flat, hit, onPlane, ownPlace, resize, snap, toParent, turnBy } from '../../src/app/ui/preview/geometry.ts'
import { parseProject } from '../../src/document/schema.ts'
import { type Mat, identity, multiply, rotate, scale, translate } from '../../src/engine/matrix.ts'
import type { Pt, Quad } from '../../src/engine/render.ts'

const lens: Mat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -1 / 1200, 1]
const PARENTS: [string, Mat][] = [
  ['turned', multiply(translate(100, 50), rotate('z', 30))],
  ['scaled and turned', multiply(rotate('z', -70), scale(2.5, 0.4), translate(-30, 80))],
  ['tilted, through the camera', multiply(lens, translate(40, -60, -200), rotate('y', 50), rotate('x', 25), scale(1.3, 1.3))],
]
type Parts = { x: number; y: number; z: number; rotation: number; sx: number; sy: number; w: number; h: number; ax: number; ay: number }
/** A quad as the engine would give it. */
function quad(p: Parts, parent: Mat = identity, tilt = 0): Quad {
  const turn = multiply(rotate('z', p.rotation), rotate('y', tilt), scale(p.sx, p.sy)), above = multiply(parent, translate(0, 0, p.z)), own = multiply(above, translate(p.x, p.y), turn)
  const box: Quad['box'] = [-p.ax * p.w, -p.ay * p.h, (1 - p.ax) * p.w, (1 - p.ay) * p.h], [l, t, r, b] = box
  return { id: 'q', corners: [flat(own, l, t)!, flat(own, r, t)!, flat(own, r, b)!, flat(own, l, b)!], anchor: flat(own, 0, 0)!, parent: above, at: [p.x, p.y], turn, box }
}
const far = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1])
const start: Parts = { x: 40, y: -30, z: 0, rotation: 0, sx: 1.2, sy: 0.8, w: 300, h: 200, ax: 0.5, ay: 0.25 }

test.each(PARENTS)('a drag follows the pointer inside a parent that is %s', (_, parent) => {
  const at: Pt = [30, -20], delta: Pt = [137, -72], [dx, dy] = toParent(parent, at, delta)
  const from = flat(parent, ...at)!, to = flat(parent, at[0] + dx, at[1] + dy)!
  expect(far([to[0] - from[0], to[1] - from[1]], delta)).toBeLessThan(0.1)
})
test('onPlane finds the point that lands somewhere on the frame', () => {
  for (const [, m] of PARENTS) expect(far(flat(m, ...onPlane(m, [120, -45])!)!, [120, -45])).toBeLessThan(0.01)
})
describe.each([['upright', 0, 0], ['turned by 30°', 30, 0], ['turned and tilted', 30, 35]])('resizing, %s', (_, rotation, tilt) => {
  const p = { ...start, rotation }, q = quad(p, tilt ? lens : identity, tilt)
  const after = (r: ReturnType<typeof resize>) => quad({ ...p, x: p.x + r.x, y: p.y + r.y, z: p.z + r.z, sx: p.sx * r.scaleX, sy: p.sy * r.scaleY }, tilt ? lens : identity, tilt)
  test('keeps the opposite corner in place and brings the dragged one to the pointer', () => {
    for (const n of [0, 1, 2, 3]) {
      const to: Pt = [q.corners[n]![0] + 25, q.corners[n]![1] + 18], now = after(resize(q, n, to, { keepShape: false, fromCentre: false }))
      expect(far(now.corners[(n + 2) % 4]!, q.corners[(n + 2) % 4]!)).toBeLessThan(0.1)
      expect(far(now.corners[n]!, to)).toBeLessThan(0.1)
    }
  })
  test('keeps the shape, the middle, or the other side when asked', () => {
    const to: Pt = [q.corners[2]![0] + 60, q.corners[2]![1] + 10], kept = resize(q, 2, to, { keepShape: true, fromCentre: false })
    expect(kept.scaleX).toBeCloseTo(kept.scaleY)
    const middle = (x: Quad) => flat(ownPlace(x), (x.box[0] + x.box[2]) / 2, (x.box[1] + x.box[3]) / 2)!
    expect(far(middle(after(resize(q, 2, to, { keepShape: false, fromCentre: true }))), middle(q))).toBeLessThan(0.1)
    const side = resize(q, 5, to, { keepShape: false, fromCentre: false })
    expect(side.scaleY).toBe(1)
    expect(far(after(side).corners[0], q.corners[0])).toBeLessThan(0.1)
  })
})
test('a layer never shrinks to nothing or turns inside out', () => {
  const q = quad(start), r = resize(q, 2, [-5000, -5000], { keepShape: false, fromCentre: false })
  expect(Math.min(r.scaleX, r.scaleY)).toBeGreaterThan(0)
})
test('turning follows the pointer around the anchor, also in a mirrored parent', () => {
  const q = quad(start), a = q.anchor
  expect(turnBy(q, [a[0] + 100, a[1]], [a[0], a[1] + 100])).toBeCloseTo(90)
  const m = quad(start, scale(-1, 1)), b = m.anchor
  expect(turnBy(m, [b[0] + 100, b[1]], [b[0], b[1] + 100])).toBeCloseTo(-90)
})
test('snapping picks the nearest line and reports its guide', () => {
  const box = (l: number, t: number, r: number, b: number) => ({ corners: [[l, t], [r, t], [r, b], [l, b]] as Quad['corners'] })
  expect(snap(box(-52, 100, 48, 140), [], [1920, 1080], 6)).toEqual({ delta: [2, 0], guides: [{ axis: 'x', at: 0 }] })
  expect(snap(box(203, 100, 303, 140), [box(100, 143, 200, 400)], [1920, 1080], 6)).toEqual({ delta: [-3, 3], guides: [{ axis: 'x', at: 200 }, { axis: 'y', at: 143 }] })
  expect(snap(box(850, 300, 955, 333), [], [1920, 1080], 6)).toEqual({ delta: [5, 0], guides: [{ axis: 'x', at: 960 }] })
  expect(snap(box(-60, 100, 48, 140), [], [1920, 1080], 5)).toEqual({ delta: [0, 0], guides: [] })
})

describe('hit', () => {
  const shape = (id: string, more: object = {}) => ({ type: 'shape', id, name: id, ...more })
  const p = parseProject({ version: 2, name: 'T', width: 640, height: 360, fps: 30, scenes: [{ id: 's', duration: 1, layers: [
    shape('back'), { type: 'group', id: 'g', name: 'g' }, shape('a', { parent: 'g' }), { type: 'group', id: 'h', name: 'h', parent: 'g' }, shape('b', { parent: 'h' }), shape('shut', { locked: true }), { type: 'group', id: 'k', name: 'k', locked: true }, shape('c', { parent: 'k' }),
  ] }] })
  const at = (id: string, x: number, w = 100) => ({ ...quad({ ...start, x, y: 0, rotation: 0, sx: 1, sy: 1, w, h: 100, ax: 0.5, ay: 0.5 }), id })
  const quads = [at('back', 0, 900), at('g', 0, 300), at('a', -100), at('h', 100), at('b', 100), at('shut', 0, 40), at('k', 300), at('c', 300)]
  test('takes the group first, then its contents', () => {
    expect(hit(quads, [100, 0], p, null)).toBe('g')
    expect(hit(quads, [100, 0], p, 'g')).toBe('h')
    expect(hit(quads, [100, 0], p, 'h')).toBe('b')
    expect(hit(quads, [-100, 0], p, 'h')).toBe('a') // next to the group that is open, on the same level as it
  })
  test('looks through the empty middle of a group, and through what is locked', () => {
    expect(hit(quads, [0, 0], p, null)).toBe('back')
    expect(hit(quads, [300, 0], p, null)).toBe('back')
    expect(hit(quads, [0, 170], p, null)).toBe(null)
  })
})
test('light over something smaller lets a click through', () => {
  const p = parseProject({ version: 2, name: 'x', width: 1920, height: 1080, fps: 60, scenes: [{ id: 's', duration: 1, layers: [
    { type: 'shape', id: 'back', name: 'back', width: 1900, height: 1000 }, { type: 'text', id: 'words', name: 'words', text: 'Hi' }, { type: 'text', id: 'shape', name: 'shape', text: 'Hi' },
    { type: 'shape', id: 'lit', name: 'lit', width: 900, height: 900, matte: { layer: 'shape' } }, { type: 'shape', id: 'glow', name: 'glow', width: 1200, height: 900, blend: 'screen' },
  ] }] })
  const at = (id: string, x: number, w: number, h: number) => ({ ...quad({ ...start, x, y: 0, w, h, sx: 1, sy: 1, ax: 0.5, ay: 0.5 }), id })
  const quads = [at('back', 0, 1900, 1000), at('words', 0, 400, 120), at('shape', 0, 400, 120), at('lit', 0, 900, 900), at('glow', 0, 1200, 900)] // “shape” only gives its form to the light
  expect(hit(quads, [0, 0], p, null)).toBe('words')
  expect(hit(quads, [500, 0], p, null)).toBe('glow') // only the background is under it there, and that is larger
  expect(hit(quads, [900, 0], p, null)).toBe('back')
  expect(hit([quads[2]!], [0, 0], p, null)).toBe('shape') // nothing else is there
  const shown = parseProject(JSON.parse(JSON.stringify(p).replace('"show":false', '"show":true')))
  expect(hit(quads, [0, 0], shown, null)).toBe('shape')
  const veiled = (end: string) => hit([quads[1]!, quads[4]!], [0, 0], { ...p, scenes: [{ ...p.scenes[0]!, layers: p.scenes[0]!.layers.map((l) => (l.id === 'glow' && l.type === 'shape' ? { ...l, blend: 'normal', fill: { kind: 'linear', from: [0, 0], to: [1, 0], stops: [{ at: 0, color: '#0d0c0b' }, { at: 1, color: end }] } } : l)) }] }, null)
  expect(veiled('#0d0c0b00')).toBe('words') // you can see through it
  expect(veiled('#0d0c0bff')).toBe('glow')
})
