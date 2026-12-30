import { applyCommands, type Command } from '../../src/document/commands.ts'
import type { Layer, Project, TextLayer } from '../../src/document/schema.ts'
import { bodyTracks } from '../../src/engine/bodies.ts'
import { brokenUses } from '../../src/engine/broken.ts'
import { convertBody } from '../../src/engine/convert.ts'
import type { Moment } from '../../src/engine/layers.ts'
import { loadEngine } from '../../src/engine/node.ts'
import { trackAt } from '../../src/engine/physics.ts'
import { layerQuads, renderFrame } from '../../src/engine/render.ts'
import { box, matchReference, maxDiff, meanDiff, scene, testEngine } from '../helpers/image.ts'

const e = await testEngine(), W = 480, H = 300
const world = (layers: object[], physics: object = {}, o: object = {}) => scene(layers, { width: W, height: H, duration: 4, scene: { physics: { duration: 4, ...physics } }, ...o })
const loose = (x: number, y: number, body: object = {}, more: object = {}) => box('#ffffff', { width: 40, height: 40, transform: { x, y }, body, ...more })
const middle = (p: Project, id: string, t: number) => {
  const { corners } = layerQuads(e, '', p, t).find((q) => q.id === id)!
  return { x: corners.reduce((s, c) => s + c[0], 0) / 4, y: corners.reduce((s, c) => s + c[1], 0) / 4, turn: (Math.atan2(corners[1][1] - corners[0][1], corners[1][0] - corners[0][0]) * 180) / Math.PI }
}
const gone = (p: Project, id: string, t: number) => { const a = middle(p, id, 0), b = middle(p, id, t); return Math.hypot(b.x - a.x, b.y - a.y) }
const moment = (p: Project, t = 0) => ({ e, dir: '', p, scene: p.scenes[0]!, t, frameT: t }) as Moment
const word = (body: object, more: object = {}) => ({ type: 'text', id: 'word', text: 'Launch', font: 'Arimo', size: 70, body: { shape: 'letters', ...body }, ...more })
const across = (from: number, to: number) => ({ keys: [{ t: 0, v: from, ease: 'linear' }, { t: 1, v: to, ease: 'linear' }] })
/** A scene with a bit of everything. */
const lively = () => world([
  box('#334455', { id: 'ball', width: 70, height: 70, shape: 'ellipse', transform: { x: across(-300, 60), y: 0 }, body: { type: 'fixed', shape: 'circle' } }),
  word({ bounce: 0.4 }), loose(150, -90, { pushX: -200, spin: 200 }, { id: 'card', transform: { x: 150, y: -90, rotation: 20 } }),
], { at: 0.2, walls: 'box' })

test('frame 200 is the same whether you jump to it or play to it', async () => {
  const [a, b] = await Promise.all([loadEngine(), loadEngine()]), p = { ...lively(), fps: 60 as const }
  for (let n = 0; n < 200; n += 7) renderFrame(b, '', p, n / 60, { scale: 0.2 })
  expect(maxDiff(renderFrame(a, '', p, 200 / 60), renderFrame(b, '', structuredClone(p), 200 / 60))).toBe(0)
})
test('a scene full of physics matches its reference images', () => {
  for (const t of [0.7, 1, 2.5]) matchReference(e, `physics-${t * 10}`, renderFrame(e, '', lively(), t), W, H)
})
test('a fixed ball animated across a word throws its letters', () => {
  const ball = box('#ff0000', { width: 60, height: 60, transform: { x: across(-350, 350) }, body: { type: 'fixed', shape: 'circle' } })
  const p = world([ball, word({}), word({}, { id: 'far', size: 30, transform: { y: -110 } })], { gravityY: 0 }), all = bodyTracks(moment(p)), way = (id: string) => all.get(id)!.map((t) => { const a = trackAt(t, 0), b = trackAt(t, 2); return Math.hypot(b.x - a.x, b.y - a.y) })
  expect(way('word')).toHaveLength(6), expect(Math.min(...way('word'))).toBeGreaterThan(50)
  expect(way('far')).toEqual([0, 0, 0, 0, 0, 0])
  expect(maxDiff(renderFrame(e, '', p, 0), renderFrame(e, '', world([ball, word({}), word({}, { id: 'far', size: 30, transform: { y: -110 } })], { at: 3 }), 0))).toBe(0)
})
test('a spring brings a pushed card home', () => {
  const p = world([loose(20, 10, { pushX: 900, pushY: -300, spin: 400, spring: 120, damping: 14 })])
  expect(gone(p, 'l0', 0.12)).toBeGreaterThan(30)
  expect(gone(p, 'l0', 3)).toBeLessThan(1), expect(Math.abs(middle(p, 'l0', 3).turn)).toBeLessThan(0.5)
})
test('a card on a spring follows its own keyframes, late', () => {
  const p = world([loose(0, 0, { spring: 120, damping: 14 }, { transform: { x: across(0, 150) } })])
  const half = middle(p, 'l0', 0.5).x
  expect(half).toBeGreaterThan(20), expect(half).toBeLessThan(74)
  expect(middle(p, 'l0', 3.5).x).toBeCloseTo(150, 0)
})
test('attraction pulls, and a negative one pushes away', () => {
  const at = (attract: number) => { const p = world([loose(0, 0, { type: 'fixed', attract }), loose(-150, 0), loose(150, 0)], { gravityY: 0 }); return [middle(p, 'l1', 0.3).x + 150, middle(p, 'l2', 0.3).x - 150] as const }
  const pull = at(1500), push = at(-1500)
  expect(pull[0]).toBeGreaterThan(20), expect(pull[1]).toBeLessThan(-20)
  expect(push[0]).toBeLessThan(-20), expect(push[1]).toBeGreaterThan(20)
})
test('a burst throws outward, what is near more than what is far, and nothing beyond its reach', () => {
  const p = world([loose(-60, 0), loose(110, 0), loose(210, -120)], { gravityY: 0, bursts: [{ id: 'b', at: 0.5, x: 0, y: 0, force: 800, radius: 200 }] })
  expect(gone(p, 'l0', 0.48)).toBeLessThan(0.001)
  expect(middle(p, 'l0', 0.7).x).toBeLessThan(-100), expect(middle(p, 'l1', 0.7).x).toBeGreaterThan(130)
  expect(gone(p, 'l0', 0.7)).toBeGreaterThan(gone(p, 'l1', 0.7)), expect(gone(p, 'l2', 0.7)).toBeLessThan(0.001)
})
test('stacked boxes come to rest on the floor', () => {
  const p = world([0, 1, 2, 3].map((i) => loose(i * 3, 100 - i * 60)), { walls: 'floor', floor: 120 })
  for (let i = 0; i < 4; i++) {
    const a = middle(p, `l${i}`, 3.4), b = middle(p, `l${i}`, 3.9)
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.5)
  }
  expect(middle(p, 'l0', 3.9).y).toBeCloseTo(100, 0)
  expect(middle(p, 'l3', 3.9).y).toBeCloseTo(-20, -1)
})
test('walls keep things in the frame', () => {
  const p = world([loose(0, 0, { pushX: 3000, pushY: -2000, bounce: 0.9 })], { walls: 'box' })
  for (let t = 0; t < 4; t += 0.1) { const m = middle(p, 'l0', t); expect(Math.abs(m.x)).toBeLessThan(W / 2 - 15), expect(Math.abs(m.y)).toBeLessThan(H / 2 - 15) }
})
test('nothing changes before physics begins, and after its length things stay', () => {
  const p = world([loose(0, 0, { spin: 90 }), word({})], { at: 1, duration: 0.5 }), still = applyCommands(p, [{ op: 'setScene', scene: 's', set: { physics: null } }])
  for (const t of [0, 0.5, 29 / 30]) expect(maxDiff(renderFrame(e, '', p, t), renderFrame(e, '', still, t))).toBe(0)
  expect(maxDiff(renderFrame(e, '', p, 1.2), renderFrame(e, '', still, 1.2))).toBeGreaterThan(100)
  expect(maxDiff(renderFrame(e, '', p, 1.6), renderFrame(e, '', p, 3))).toBe(0)
})
test('a layer that comes later begins to fall when it comes, and one that is gone is in nobody\'s way', () => {
  const p = world([loose(0, -100, {}, { start: 1 }), loose(0, 0, { type: 'fixed' }, { end: 0.5 })])
  expect(middle(p, 'l0', 1).y).toBeCloseTo(-100, 1), expect(middle(p, 'l0', 1.4).y).toBeGreaterThan(60)
})
test('a loose layer inside a turned, scaled group falls straight down on the frame', () => {
  const p = world([{ type: 'group', id: 'g', transform: { x: 50, y: -60, rotation: 130, scaleX: 0.5, scaleY: 0.5 } }, loose(40, 30, {}, { parent: 'g', id: 'c' })]), a = middle(p, 'c', 0), b = middle(p, 'c', 0.2)
  expect(b.x).toBeCloseTo(a.x, 1), expect(b.y - a.y).toBeGreaterThan(30), expect(b.turn).toBeCloseTo(a.turn, 1)
})
test('a loose group takes its layers along', () => {
  const p = world([{ type: 'group', id: 'g', body: {} }, loose(-30, 0, null as never, { parent: 'g', id: 'a' }), loose(30, 0, null as never, { parent: 'g', id: 'b' })])
  expect(middle(p, 'a', 0.2).y).toBeGreaterThan(30), expect(middle(p, 'a', 0.2).y).toBeCloseTo(middle(p, 'b', 0.2).y, 3)
})
test('motion blur streaks what falls', () => {
  const p = world([loose(0, -100)])
  expect(meanDiff(renderFrame(e, '', p, 0.3, { blurSamples: 8 }), renderFrame(e, '', p, 0.3))).toBeGreaterThan(0.2)
})
const layerOf = (p: Project, id: string): Layer => p.scenes[0]!.layers.find((l) => l.id === id)!
const baked = (p: Project, id: string) => {
  const made = convertBody(e, '', p, id)
  if (!Array.isArray(made)) throw new Error(made.refused)
  return applyCommands(p, made as Command[])
}
const farthest = (a: Project, b: Project) => Math.max(...Array.from({ length: 40 }, (_, i) => meanDiff(renderFrame(e, '', a, i / 15), renderFrame(e, '', b, i / 15))))
test('converted physics looks the same', () => {
  // They push each other, so they are converted together.
  const p = lively(), all = baked(p, 'card')
  expect([layerOf(all, 'card').body, layerOf(all, 'word').body]).toEqual([null, null])
  expect((layerOf(all, 'word') as TextLayer).letters).toHaveLength(6)
  expect(farthest(p, all)).toBeLessThan(0.6)
  // Far from everything else, one is enough, and it still pushes what comes near.
  const two = world([loose(-150, -50), loose(150, -50, { spin: 90 })]), one = baked(two, 'l0')
  expect([layerOf(one, 'l0').body?.type, layerOf(one, 'l1').body?.type]).toEqual(['fixed', 'loose'])
  expect(farthest(two, one)).toBeLessThan(0.6)
  const alone = baked(world([loose(0, 0, { spin: 100 }, { parent: 'g' }), { type: 'group', id: 'g', transform: { rotation: 40, scaleX: 0.7, scaleY: 0.7 } }]), 'l0')
  expect(layerOf(alone, 'l0').body).toBeNull()
  expect(convertBody(e, '', world([word({}, { moves: [{ id: 'm', move: 'wordSwap', params: { list: 'Go' } }] })]), 'word')).toEqual({ refused: expect.stringMatching(/keyframes/) })
})
test('60 bodies for 5 s take under 150 ms, and moving something else does not compute again', () => {
  const p = world([...Array.from({ length: 60 }, (_, i) => loose((i % 10) * 44 - 200, -100 - Math.floor(i / 10) * 44)), box('#ff0000', { id: 'other' })], { walls: 'box', duration: 5 }, { duration: 5 })
  let began = performance.now()
  const first = bodyTracks(moment(p))
  expect(performance.now() - began).toBeLessThan(150)
  const moved = applyCommands(p, [{ op: 'setLayer', layer: 'other', set: { transform: { x: 50 } } }])
  began = performance.now()
  expect(bodyTracks(moment(moved)).get('l5')).toBe(first.get('l5'))
  expect(performance.now() - began).toBeLessThan(15)
  expect(bodyTracks(moment(applyCommands(p, [{ op: 'setLayer', layer: 'l3', set: { transform: { x: 50 } } }]))).get('l5')).not.toBe(first.get('l5'))
})
test('bodies that cannot work are reported', () => {
  const said = brokenUses(e, '', world([loose(0, 0, {}, { is3D: true }), loose(0, 0, { shape: 'letters' }), { type: 'adjustment', body: {} }, loose(0, 0)])).map((x) => `${x.rule} ${x.layer} ${x.problem}`)
  expect(said).toHaveLength(3)
  expect(said[0]).toMatch(/body l0 .*3D/), expect(said[1]).toMatch(/body l1 .*letters/), expect(said[2]).toMatch(/body l2 .*adjustment/)
})
test('walls stand where they are put', () => {
  const p = world([loose(0, 0, { pushX: -900, bounce: 0, friction: 0 })], { walls: 'box', left: -90, floor: 40 }), id = p.scenes[0]!.layers[0]!.id
  expect(middle(p, id, 3).x).toBeCloseTo(-70, 0)
  expect(middle(p, id, 3).y).toBeCloseTo(20, 0)
})
test('a word that shrinks into place comes to rest as wide as without physics', () => {
  const grow = { keys: [{ t: 0, v: 1.5 }, { t: 0.5, v: 1 }] }, transform = { scaleX: grow, scaleY: grow }
  const p = world([word({ spring: 120, damping: 14 }, { transform })], { gravityY: 0, walls: 'none' }), all = bodyTracks(moment(p)).get('word')!
  const still = bodyTracks(moment(world([word({ spring: 120, damping: 14 })], { gravityY: 0, walls: 'none' }))).get('word')!
  all.forEach((t, i) => expect(Math.abs(trackAt(t, 3.5).x - trackAt(still[i]!, 0).x), `letter ${i}`).toBeLessThan(1))
})
