import { layerMoves } from '../../src/catalog/index.ts'
import type { Project } from '../../src/document/schema.ts'
import { brokenUses } from '../../src/engine/broken.ts'
import type { Moment } from '../../src/engine/layers.ts'
import { motionOf, placeOf } from '../../src/engine/motion.ts'
import { layerBox, layerQuads, renderFrame } from '../../src/engine/render.ts'
import { box, matchReference, maxDiff, pixel, scene, testEngine } from '../helpers/image.ts'

const e = await testEngine()
const W = 480, H = 200, draw = (p: Project, t: number, o = {}) => renderFrame(e, '', p, t, o)
const use = (move: string, params: object = {}, more: object = {}) => ({ id: 'm', move, duration: 1, params, ...more })
const moment = (p: Project, t = 0) => ({ e, ck: e.ck, dir: '', p, scene: p.scenes[0]!, t, frameT: t }) as unknown as Moment
const at = (p: Project, id: string, t: number) => motionOf(moment(p, t), p.scenes[0]!.layers.find((l) => l.id === id)!, t)
const k = (t: number, v: number) => ({ t, v, ease: 'linear' })
const across = (to: number) => ({ keys: [k(0, 0), k(1, to)] })
const LINE = { fill: null, stroke: { width: 10, color: '#ffffff' } }
/** A card with a button; `drawOn` gets a line to draw, and `follow` something to go after. */
const card = (moves: object[], more: object = {}) => scene([
  { id: 'lead', type: 'shape', width: 30, height: 30, transform: { x: { keys: [k(0, -200), k(1, 200)] }, y: 80 }, fill: { kind: 'solid', color: '#ff7d47' } },
  { id: 'card', type: 'group', moves, ...more },
  { type: 'shape', parent: 'card', width: 260, height: 130, radius: 20, fill: { kind: 'solid', color: '#e8e8ee' } },
  { type: 'shape', parent: 'card', width: 110, height: 36, radius: 18, transform: { y: 30 }, fill: { kind: 'solid', color: '#3322cc' } },
], { width: W, height: H, duration: 3 })
const one = (id: string, params: object = {}, more: object = {}) => id === 'drawOn'
  ? scene([{ type: 'shape', width: 260, height: 130, radius: 20, ...LINE, moves: params && [use(id, params, more)] }], { width: W, height: H, duration: 3 })
  : card([use(id, id === 'follow' ? { layer: 'lead', ...params } : params, more)], id === 'loop' ? { transform: { rotation: { keys: [k(0, 0), k(0.5, 20), k(1, 0)] } } } : {})
const without = (p: Project): Project => ({ ...p, scenes: p.scenes.map((s) => ({ ...s, layers: s.layers.map((l) => ({ ...l, moves: [] })) })) })
/** Moves of product videos have tests of their own, in ui-moves. */
const UI = ['cursor', 'press', 'cardStack', 'zoomTo'], own = layerMoves.filter((m) => !UI.includes(m.id)), turning = own.filter((m) => m.params.some((x) => x.name === 'direction')).map((m) => m.id)

test('there is a move for each way a layer comes, goes or stays alive', () => expect(own.map((m) => m.id)).toEqual(expect.arrayContaining(['fade', 'slide', 'pop', 'flip', 'wipe', 'drawOn', 'wiggle', 'loop', 'follow'])))
test.each(own.filter((m) => m.id !== 'follow').map((m) => m.id))('%s leaves nothing behind when it is over', (id) => {
  const p = one(id)
  expect(maxDiff(draw(p, 1.5), draw(without(p), 1.5))).toBe(0)
})
test.each(turning)('%s, direction out, starts as the plain layer', (id) => {
  const p = one(id, { direction: 'out' }, { at: 1 })
  expect(maxDiff(draw(p, 0.9), draw(without(p), 0.9))).toBe(0)
  expect(maxDiff(draw(p, 2.5), draw(without(p), 2.5))).toBeGreaterThan(20)
})
test.each(own.map((m) => m.id))('%s matches its reference images, and is the same each time', (id) => {
  for (const pct of [25, 60]) {
    const now = draw(one(id), pct / 100)
    matchReference(e, `${id}-${pct}`, now, W, H)
    expect(maxDiff(now, draw(one(id), pct / 100))).toBe(0)
  }
})

const lone = (moves: object[], more: object = {}) => scene([box('#ffffff', { id: 'a', moves, ...more })])
test('pop goes past its size and settles exactly', () => {
  const s = [0.2, 0.4, 0.6, 1].map((t) => at(lone([use('pop', { bounce: 0.35 })]), 'a', t).scaleX)
  expect(Math.max(...s)).toBeGreaterThan(1.02)
  expect(s.at(-1)).toBe(1)
})
test('a pop without bounce never goes past its size', () => {
  for (let t = 0; t <= 1; t += 0.05) expect(at(lone([use('pop', { bounce: 0 })]), 'a', t).scaleX).toBeLessThanOrEqual(1)
})
test('on a group, children take turns', () => {
  const p = scene([{ id: 'g', type: 'group', moves: [use('slide', { each: 'children', overlap: 0 })] }, ...['a', 'b', 'c'].map((id) => box('#ffffff', { id, parent: 'g' }))])
  expect(['a', 'b', 'c'].map((id) => at(p, id, 0.4).y).filter((_, i) => i !== 1)).toEqual([0, 120])
  expect(at(p, 'g', 0.4).y).toBe(0)
  const back = structuredClone(p)
  back.scenes[0]!.layers[0]!.moves[0]!.params.order = 'backward'
  expect(['a', 'c'].map((id) => at(back, id, 0.4).y)).toEqual([120, 0])
})
test('moves add up: offsets add, sizes and opacities multiply', () => {
  const ease = 'linear', p = lone([use('slide', { distance: 100, ease }), { ...use('slide', { distance: 50, ease }), id: 'n' }, { ...use('fade', { ease }), id: 'f' }])
  expect(at(p, 'a', 0.5)).toMatchObject({ y: 75, opacity: 0.125 })
})
test('a move may begin before its layer, so a scene can open in the middle of it', () => {
  expect(at(lone([use('slide', { distance: 100, ease: 'linear' }, { at: -0.5 })]), 'a', 0).y).toBeCloseTo(50, 5)
})

const pair = (params: object, more: object = {}) => scene([box('#ffffff', { id: 'lead', transform: { x: across(300) } }), box('#ffffff', { id: 'a', moves: [use('follow', { layer: 'lead', ...params })], ...more })])
test('follow is late by its delay, and stays where it got to', () => {
  expect(at(pair({ delay: 0.2 }), 'a', 0.7).x).toBeCloseTo(150, 0)
  expect(at(pair({ delay: 0.2, amount: 0.5 }), 'a', 0.7).x).toBeCloseTo(75, 0)
  expect(at(pair({ delay: 0.2 }), 'a', 1.9).x).toBeCloseTo(300, 5)
})
test('follow also takes what the moves of the other layer do', () => {
  const p = scene([box('#ffffff', { id: 'lead', moves: [use('slide', { distance: 100, ease: 'linear' })] }), box('#ffffff', { id: 'a', moves: [use('follow', { layer: 'lead', delay: 0 })] })])
  expect(at(p, 'a', 0.5).y).toBeCloseTo(-50, 5)
})
test('a follower in a group of half the size moves twice as far there, and just as far on the frame', () => {
  const p = scene([{ id: 'g', type: 'group', transform: { scaleX: 0.5, scaleY: 0.5 } }, box('#ffffff', { id: 'lead', transform: { x: across(300) } }), box('#ffffff', { id: 'a', parent: 'g', moves: [use('follow', { layer: 'lead', delay: 0 })] })])
  expect(at(p, 'a', 0.5).x).toBeCloseTo(300, 5)
})
test('two layers that follow each other stand still instead of hanging, and so does a group that follows its own child', () => {
  const circle = scene([box('#ffffff', { id: 'a', moves: [use('follow', { layer: 'b' })] }), box('#ffffff', { id: 'b', transform: { x: across(100) }, moves: [use('follow', { layer: 'a' })] })])
  expect([at(circle, 'a', 0.5).x, at(circle, 'b', 0.5).x]).toEqual([0, 0])
  const nested = scene([{ id: 'g', type: 'group', moves: [use('follow', { layer: 'a' })] }, box('#ffffff', { id: 'a', parent: 'g', transform: { x: across(100) } })])
  expect(at(nested, 'g', 0.5).x).toBe(0)
  expect(() => draw(nested, 0.5)).not.toThrow()
})
test('thirty layers that follow one another take no time', () => {
  const p = scene(Array.from({ length: 30 }, (_, i) => box('#ffffff', { id: `f${i}`, transform: { x: i ? 0 : across(300) }, moves: i ? [use('follow', { layer: `f${i - 1}`, delay: 0.01 })] : [] })))
  const began = performance.now()
  expect(at(p, 'f29', 0.9).x).toBeCloseTo((0.9 - 0.29) * 300, 0)
  expect(performance.now() - began).toBeLessThan(100)
})
test('loop plays the keyframes again and again, also back and forth', () => {
  const x = (mode: string, t: number) => {
    const p = lone([use('loop', { length: 0.5, mode }, { duration: 1.8 })], { transform: { x: { keys: [k(0, 0), k(0.5, 100)] } } })
    return placeOf(moment(p, t), p.scenes[0]!.layers[0]!)[3]
  }
  for (const t of [0.1, 0.6, 1.1]) expect(x('repeat', t)).toBeCloseTo(20, 5)
  expect(x('back and forth', 0.6)).toBeCloseTo(80, 5)
  expect(x('repeat', 1.9)).toBe(100)
})
test('wiggle drifts smoothly, by no more than asked, and rests at both ends', () => {
  const p = lone([use('wiggle', { x: 12, y: 0, rotation: 0 })]), x = Array.from({ length: 101 }, (_, i) => at(p, 'a', i / 100).x)
  expect([x[0], x[100]]).toEqual([0, 0])
  expect(Math.max(...x.map(Math.abs))).toBeGreaterThan(1)
  expect(Math.max(...x.map(Math.abs))).toBeLessThanOrEqual(12)
  expect(Math.max(...x.slice(1).map((v, i) => Math.abs(v - x[i]!)))).toBeLessThan(2)
})

test('wipe shows its part of a group, measured on what is in it', () => {
  const p = card([use('wipe', { ease: 'linear' })]), px = draw(p, 0.5)
  expect(pixel(px, W, 240 - 100, 60)).toEqual([232, 232, 238])
  expect(pixel(px, W, 240 + 100, 60)).toEqual([0, 0, 0])
})
test('a layer move works on text, together with a text move', () => {
  const p = scene([{ id: 'a', type: 'text', text: 'Hi', font: 'Arimo', size: 60, moves: [use('blurIn'), { ...use('slide', { ease: 'linear', distance: 40 }), id: 'n' }] }])
  expect(at(p, 'a', 0.5).y).toBe(20)
  expect(brokenUses(e, '', p)).toEqual([])
})
test('the box and the handles go along with a move', () => {
  const p = lone([use('slide', { ease: 'linear', distance: 40 })])
  expect(layerBox(e, '', p, p.scenes[0]!, p.scenes[0]!.layers[0]!, 0.5)).toEqual([-10, 10, 10, 30])
  expect(layerQuads(e, '', p, 0.5)[0]!.anchor).toEqual([0, 20])
})
test('motion blur sees a move: also one of the group, or of the layer that is followed', () => {
  const blurred = (p: Project) => maxDiff(draw(p, 0.1, { blurSamples: 4 }), draw(p, 0.1))
  expect(blurred(lone([use('slide', { ease: 'linear', distance: 60 }, { duration: 0.2 })]))).toBeGreaterThan(20)
  const far = pair({ delay: 0 })
  far.scenes[0]!.layers[0]!.transform.opacity = 0
  expect(blurred(far)).toBeGreaterThan(20)
  expect(blurred(lone([use('slide')], { moves: [use('slide', {}, { at: 1.5, duration: 0.2, params: { direction: 'out' } })] }))).toBe(0)
})
test('a move for text on a shape, a layer that is not there, and one that was never chosen are reported', () => {
  const problems = (moves: object[]) => brokenUses(e, '', lone(moves)).map((b) => b.problem)
  expect(problems([use('blurIn')])[0]).toMatch(/text/)
  expect(problems([use('follow', { layer: 'gone' })])[0]).toMatch(/"gone"/)
  expect(problems([use('follow')])[0]).toMatch(/layer/)
  expect(problems([use('nope')])[0]).toMatch(/no move "nope"/)
  expect(problems([use('slide', { distnace: 3 })])[0]).toMatch(/distnace.*distance/)
  expect(() => draw(lone([use('nope'), use('follow', { layer: 'gone' })]), 0.5)).not.toThrow()
})
