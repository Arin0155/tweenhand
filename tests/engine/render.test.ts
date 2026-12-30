import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseProject } from '../../src/document/schema.ts'
import { project } from '../../src/engine/matrix.ts'
import { layerQuads, renderFrame } from '../../src/engine/render.ts'
import { encodePng } from '../../src/engine/skia.ts'
import { box, maxDiff, pixel, scene, testEngine } from '../helpers/image.ts'

const e = await testEngine()
const heap = () => (e.ck as unknown as { HEAPU8: Uint8Array }).HEAPU8.length
const DIR = import.meta.dirname
const at = (p: ReturnType<typeof scene>, t: number) => pixel(renderFrame(e, DIR, p, t), 100, 50, 50)
const RED = [255, 0, 0], BLACK = [0, 0, 0]
const keys = (...k: [number, number][]) => ({ keys: k.map(([t, v]) => ({ t, v, ease: 'linear' })) })

test('a red rectangle covers exactly its expected pixels', () => {
  const f = renderFrame(e, DIR, scene([box('#ff0000')]), 0)
  expect(f.length).toBe(100 * 100 * 4)
  for (const [x, y] of [[40, 40], [59, 59]] as const) expect(pixel(f, 100, x, y)).toEqual(RED)
  for (const [x, y] of [[39, 40], [60, 59], [50, 60], [50, 39]] as const) expect(pixel(f, 100, x, y)).toEqual(BLACK)
  expect(f[3]).toBe(255)
})
test('a parent rotation of 90 degrees moves its child to the expected pixel', () => {
  const p = scene([{ type: 'group', transform: { rotation: 90 } }, box('#ff0000', { parent: 'l0', width: 10, height: 10, transform: { x: 30 } })])
  const f = renderFrame(e, DIR, p, 0)
  expect(pixel(f, 100, 50, 80)).toEqual(RED)
  expect(pixel(f, 100, 80, 50)).toEqual(BLACK)
})
test('a layer is visible at start and hidden at end', () => {
  const p = scene([box('#ff0000', { start: 0.5, end: 1 })])
  const lit = (t: number) => pixel(renderFrame(e, DIR, p, t), 100, 50, 50)[0]
  expect([lit(0.49), lit(0.5), lit(0.99), lit(1)]).toEqual([0, 255, 255, 0])
})
test('keyframes count from the start of their layer', () => {
  const p = scene([box('#ff0000', { start: 1, transform: { x: keys([0, 0], [0.5, 30]) } })])
  expect(pixel(renderFrame(e, DIR, p, 1.5), 100, 80, 50)).toEqual(RED)
})
test('rendering t=1 gives identical bytes alone and after t=0 and t=3', () => {
  const p = scene([box('#ff0000', { transform: { rotation: keys([0, 0], [4, 300]) } })], { duration: 4 })
  const alone = renderFrame(e, DIR, p, 1)
  renderFrame(e, DIR, p, 0)
  renderFrame(e, DIR, p, 3)
  expect(maxDiff(alone, renderFrame(e, DIR, p, 1))).toBe(0)
})
test('300 frames do not grow Skia memory', () => {
  const grad = { kind: 'linear', stops: [{ at: 0, color: '#ff0000' }, { at: 1, color: '#0000ff' }] }
  const p = scene([box('#ff0000', { fill: grad, radius: 5, stroke: { width: 2, color: '#ffffff' }, trimEnd: 0.5 })], { width: 640, height: 640 })
  let size = 0
  for (let i = 0; i < 300; i++) {
    renderFrame(e, DIR, p, (i % 60) / 30)
    if (i === 20) size = heap()
  }
  expect(heap()).toBe(size)
})
test('time below 0 or past the end clamps to the first or last frame', () => {
  const p = scene([box('#ff0000', { transform: { x: keys([0, -40], [2, 40]) } })])
  expect(maxDiff(renderFrame(e, DIR, p, -1), renderFrame(e, DIR, p, 0))).toBe(0)
  expect(maxDiff(renderFrame(e, DIR, p, 99), renderFrame(e, DIR, p, 2 - 1 / 30))).toBe(0)
})
test('a project without scenes renders black instead of crashing', () => {
  expect(pixel(renderFrame(e, DIR, { ...scene([]), scenes: [] }, 0), 100, 5, 5)).toEqual(BLACK)
})
test('scenes play one after another', () => {
  const p = scene([], { scene: { background: { kind: 'solid', color: '#ff0000' } } })
  const two = { ...p, scenes: [p.scenes[0]!, { ...p.scenes[0]!, id: 's2', background: { kind: 'solid' as const, color: '#0000ff' } }] }
  expect(pixel(renderFrame(e, DIR, two, 1.99), 100, 5, 5)).toEqual(RED)
  expect(pixel(renderFrame(e, DIR, two, 2), 100, 5, 5)).toEqual([0, 0, 255])
})
test('a missing image draws a magenta checkerboard', () => {
  const f = renderFrame(e, DIR, scene([{ type: 'image', asset: 'assets/none.png', width: 100, height: 100 }]), 0)
  const seen = new Set(Array.from({ length: 100 }, (_, i) => pixel(f, 100, i, 3).join()))
  expect(seen).toContain('255,0,255')
  expect(seen).toContain('0,0,0')
})
test('scale renders a smaller frame of the same picture', () => {
  const f = renderFrame(e, DIR, scene([box('#ff0000')]), 0, { scale: 0.5 })
  expect(f.length).toBe(50 * 50 * 4)
  expect(pixel(f, 50, 25, 25)).toEqual(RED)
  expect(pixel(f, 50, 18, 25)).toEqual(BLACK)
})
test('a linear gradient runs across the layer, a trimmed line stops part way', () => {
  const grad = { kind: 'linear', from: [0, 0], to: [1, 0], stops: [{ at: 0, color: '#000000' }, { at: 1, color: '#ffffff' }] }
  const f = renderFrame(e, DIR, scene([box('', { width: 100, height: 40, fill: grad })]), 0)
  expect(pixel(f, 100, 5, 50)[0]).toBeLessThan(30)
  expect(pixel(f, 100, 95, 50)[0]).toBeGreaterThan(225)
  const line = scene([{ type: 'shape', shape: 'path', path: 'M0 10 L100 10', width: 100, height: 20, fill: null, stroke: { width: 6, color: '#ff0000' }, trimEnd: 0.5 }])
  const g = renderFrame(e, DIR, line, 0)
  expect(pixel(g, 100, 25, 50)).toEqual(RED)
  expect(pixel(g, 100, 75, 50)).toEqual(BLACK)
})
test('frames of many sizes do not pile up Skia memory', () => {
  const p = scene([box('#ff0000', { effects: [{ id: 'g', effect: 'glow' }, { id: 's', effect: 'shadow' }] })], { width: 1280, height: 720 })
  let size = 0
  for (let i = 0; i < 24; i++) {
    renderFrame(e, DIR, p, 0, { scale: 1 - i / 100 })
    if (i === 1) size = heap()
  }
  expect(heap()).toBeLessThanOrEqual(size * 1.25)
})
test.each([['flat', {}], ['turned in 3D', { is3D: true, transform: { rotateY: 25 } }]])('a picture shown much smaller than it is keeps fine lines even (%s)', (_, more) => {
  const n = 500, px = new Uint8Array(n * n * 4).fill(255), dir = mkdtempSync(join(tmpdir(), 'charm-'))
  for (let i = 0; i < n * n; i++) if ((i % n) % 7 === 0) px.set([0, 0, 0], i * 4) // one black column in seven: 219 on average
  writeFileSync(join(dir, 'lines.png'), encodePng(e, px, n, n))
  const f = renderFrame(e, dir, scene([{ type: 'image', asset: 'lines.png', width: 100, height: 100, ...more }]), 0)
  const row = Array.from({ length: 60 }, (_, x) => pixel(f, 100, 20 + x, 50)[0])
  expect(Math.min(...row)).toBeGreaterThan(175)
  expect(Math.abs(row.reduce((a, b) => a + b) / row.length - 219)).toBeLessThan(6)
})
test('layerQuads follow a turned and scaled group', () => {
  const p = scene([
    { type: 'group', transform: { rotation: 90, scaleX: 2, scaleY: 2 } },
    { ...box('#ff0000'), parent: 'l0', width: 100, height: 40, transform: { x: 50 } },
  ])
  const quads = layerQuads(e, '', p, 0.5), child = quads.find((q) => q.id === 'l1')!, group = quads.find((q) => q.id === 'l0')!
  const want = [[40, 0], [40, 200], [-40, 200], [-40, 0]]
  for (const q of [child, group]) q.corners.flat().forEach((v, i) => expect(v).toBeCloseTo(want.flat()[i]!, 2))
  child.anchor.forEach((v, i) => expect(v).toBeCloseTo([0, 100][i]!, 2))
  group.anchor.forEach((v) => expect(v).toBeCloseTo(0, 2))
  // `parent` turns the layer's own x, y into a place on the frame.
  const [x, y, , w] = project(child.parent, 50, 0)
  expect([x / w, y / w].map((v) => Math.round(v * 100) / 100 + 0)).toEqual([0, 100])
})
test('layerQuads run from back to front and leave out layers that are not on screen', () => {
  const p = scene([{ ...box('#ff0000'), end: 0.4 }, box('#ff0000'), { type: 'group' }, { ...box('#ff0000'), parent: 'l2' }, { ...box('#ff0000'), start: 1 }, box('#ff0000')])
  expect(layerQuads(e, '', p, 0.5).map((q) => q.id)).toEqual(['l1', 'l2', 'l3', 'l5'])
})
test('a hidden layer is not drawn, but still works as a matte', () => {
  const p = scene([{ ...box('#ff0000'), hidden: true }])
  expect(at(p, 0)).toEqual(BLACK)
  const matte = scene([{ ...box('#ffffff'), hidden: true }, { ...box('#ff0000'), matte: { layer: 'l0' } }])
  expect(at(matte, 0)).toEqual(RED)
})
test('hiding a group hides what is in it, and layerQuads leaves it out', () => {
  const p = scene([{ type: 'group', hidden: true }, { ...box('#ff0000'), parent: 'l0' }])
  expect(at(p, 0)).toEqual(BLACK)
  expect(layerQuads(e, '', p, 0)).toEqual([])
  // A parent that is no group only lends its position.
  expect(at(scene([{ ...box('#00ff00'), hidden: true }, { ...box('#ff0000'), parent: 'l0' }]), 0)).toEqual(RED)
})
test('layerQuads hold the layers across all scenes as well, but not those that a background hides', () => {
  const p = parseProject({ version: 2, name: 'T', width: 100, height: 100, fps: 30, scenes: [{ id: 'a', duration: 1 }, { id: 'b', duration: 1, background: null, layers: [{ ...box('#ff0000'), id: 'own', name: 'own' }] }],
    overlay: { layers: [{ ...box('#00ff00'), id: 'logo', name: 'logo', transform: { x: { keys: [{ t: 0, v: 0 }, { t: 2, v: 20 }] } } }, { ...box('#0000ff'), id: 'back', name: 'back', behind: true }] } })
  expect(layerQuads(e, '', p, 0.5).map((q) => q.id)).toEqual(['logo'])
  expect(layerQuads(e, '', p, 1.5).map((q) => q.id)).toEqual(['back', 'own', 'logo'])
  expect(layerQuads(e, '', p, 1)[2]!.at[0]).toBeCloseTo(10)
})
