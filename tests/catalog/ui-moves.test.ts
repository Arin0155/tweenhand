import { cursorShape } from '../../src/catalog/cursor.ts'
import { evaluateMoves, layerMoves } from '../../src/catalog/index.ts'
import type { Layer, Project, TextLayer } from '../../src/document/schema.ts'
import { brokenUses } from '../../src/engine/broken.ts'
import type { Moment } from '../../src/engine/layers.ts'
import { evaluateCamera, motionOf } from '../../src/engine/motion.ts'
import { layerBox, renderFrame } from '../../src/engine/render.ts'
import { layoutText } from '../../src/engine/text.ts'
import { box, matchReference, maxDiff, moveScene, scene, testEngine } from '../helpers/image.ts'

const e = await testEngine(), W = 480, H = 200
const use = (move: string, params: object = {}, more: object = {}) => ({ id: 'm', move, duration: 1, params, ...more })
const moment = (p: Project, t = 0) => ({ e, ck: e.ck, dir: '', p, scene: p.scenes[0]!, t, frameT: t }) as unknown as Moment
const by = (p: Project, id: string) => p.scenes[0]!.layers.find((l) => l.id === id) as Layer
const at = (p: Project, id: string, t: number) => motionOf(moment(p, t), by(p, id), t)
const k = (t: number, v: number) => ({ t, v, ease: 'linear' })
const big = { width: W, height: H, duration: 3 }
const desk = (button: object = {}, params: object = {}, cursor: object = {}, scene_: object = {}) => scene([
  { type: 'shape', id: 'button', width: 120, height: 44, radius: 22, transform: { x: -100, y: 40 }, fill: { kind: 'solid', color: '#3322cc' }, ...button },
  cursorShape({ id: 'cursor', transform: { x: 200, y: 60 }, moves: [use('cursor', { to: 'button', ...params })], ...cursor }),
], { ...big, scene: { background: { kind: 'solid', color: '#e8e8ee' }, ...scene_ } })

test('the cursor lands on the button and the button goes down at that moment', () => {
  const p = desk(), tip = at(p, 'cursor', 0.8)
  expect([tip.x + 200, tip.y + 60]).toEqual([expect.closeTo(-100, 0), expect.closeTo(40, 0)])
  expect(at(p, 'button', 0.7).scaleX).toBe(1)
  expect(at(p, 'button', 0.85).scaleX).toBeLessThan(0.97)
  expect(at(p, 'button', 1.6).scaleX).toBeCloseTo(1, 3)
  expect(at(p, 'cursor', 0.85).scaleX).toBeLessThan(0.97)
  expect(at(p, 'cursor', 2.5).x + 200).toBeCloseTo(-100, 5)
})
test('without a click nothing goes down, and the point can be anywhere on the button', () => {
  const p = desk({}, { click: false, pointX: 1, pointY: 0 }), tip = at(p, 'cursor', 0.8)
  expect(at(p, 'button', 0.85).scaleX).toBe(1)
  expect([tip.x + 200, tip.y + 60]).toEqual([expect.closeTo(-40, 5), expect.closeTo(18, 5)])
})
test('the cursor finds a button that moves meanwhile, and lets it go after the click', () => {
  const p = desk({ transform: { x: { keys: [k(0, -200), k(2, 200)] } } })
  expect(at(p, 'cursor', 0.8).x + 200).toBeCloseTo(-40, 5)
  expect(at(p, 'cursor', 1.8).x + 200).toBeCloseTo(-40, 5)
})
test('one cursor goes from button to button', () => {
  const p = scene([box('#fff000', { id: 'a', transform: { x: -100 } }), box('#fff000', { id: 'b', transform: { x: 100 } }), cursorShape({ id: 'cursor', transform: { x: 0, y: 90 }, moves: [use('cursor', { to: 'a' }), { ...use('cursor', { to: 'b' }, { at: 1.2 }), id: 'n' }] })], big)
  expect(at(p, 'cursor', 1).x).toBeCloseTo(-100, 5)
  expect(at(p, 'cursor', 2.3).x).toBeCloseTo(100, 5)
  expect(at(p, 'b', 2.05).scaleX).toBeLessThan(0.97)
  expect(at(p, 'a', 2.05).scaleX).toBeCloseTo(1, 3)
})
test('a cursor on the frame hits a 3D button where the camera shows it', () => {
  const p = desk({ is3D: true }, {}, {}, { camera: { x: 50, zoom: 1.5 } }), [l, t, r, b] = layerBox(e, '', p, p.scenes[0]!, by(p, 'button'), 0.8)!, tip = at(p, 'cursor', 0.8)
  expect([tip.x + 200, tip.y + 60]).toEqual([expect.closeTo((l + r) / 2, 3), expect.closeTo((t + b) / 2, 3)])
})
test('a cursor that is gone before its click presses nothing', () => expect(at(desk({}, {}, { end: 0.5 }), 'button', 0.85).scaleX).toBe(1))
test('press goes down and comes back by itself', () => {
  const p = scene([box('#ffffff', { id: 'a', moves: [use('press', { depth: 0.1 })] })])
  expect(at(p, 'a', 0).scaleX).toBe(1)
  expect(at(p, 'a', 0.08).scaleX).toBeLessThan(0.93)
  expect(at(p, 'a', 1).scaleX).toBe(1)
})

const pile = (params: object = {}) => scene([
  { id: 'g', type: 'group', moves: [use('cardStack', { ease: 'linear', overlap: 1, ...params })] },
  ...[-150, 0, 150].map((x, i) => ({ type: 'shape', id: `c${i}`, parent: 'g', width: 120, height: 130, radius: 14, transform: { x }, fill: { kind: 'solid', color: ['#7a5cff', '#ff7d47', '#27b08b'][i] } })),
], big)
test('cards wait in a pile with the last one in front, and end in their own places', () => {
  const p = pile(), x = (t: number) => ['c0', 'c1', 'c2'].map((id, i) => [-150, 0, 150][i]! + at(p, id, t).x)
  expect(x(0).map((v) => v + 0)).toEqual([0, 0, 0])
  expect(['c0', 'c1', 'c2'].map((id) => at(p, id, 0).y + 0)).toEqual([-48, -24, 0])
  expect(['c0', 'c1', 'c2'].map((id) => at(p, id, 0).scaleX)).toEqual([expect.closeTo(0.88), expect.closeTo(0.94), 1])
  expect(x(1)).toEqual([-150, 0, 150])
  expect(brokenUses(e, '', scene([box('#ffffff', { moves: [use('cardStack')] })]))[0]!.problem).toMatch(/group/)
})

const zoomed = (params: object = {}, detail: object = {}, moves: object[] = []) => scene([
  { type: 'shape', id: 'page', is3D: true, width: 440, height: 180, radius: 12, fill: { kind: 'solid', color: '#ffffff' } },
  { type: 'shape', id: 'detail', is3D: true, width: 90, height: 30, radius: 8, transform: { x: 120, y: -50 }, fill: { kind: 'solid', color: '#ff7d47' }, ...detail },
], { ...big, scene: { camera: { moves: [use('zoomTo', { to: 'detail', ...params }), ...moves] } } })
test.each([{}, { transform: { x: 120, y: -50, z: 300 } }, { transform: { x: 120, y: -50, scaleX: 0.5, scaleY: 0.5 } }])('zoomTo puts the layer in the middle at the asked size: %j', (detail) => {
  const p = zoomed({}, detail), [l, t, r, b] = layerBox(e, '', p, p.scenes[0]!, by(p, 'detail'), 1)!
  expect((l + r) / 2).toBeCloseTo(0, 0)
  expect((t + b) / 2).toBeCloseTo(0, 0)
  expect(Math.max((r - l) / W, (b - t) / H)).toBeCloseTo(0.7, 2)
})
test('zoomTo begins at the camera there is, stays, and goes back when asked', () => {
  const p = zoomed({}, {}, [{ ...use('zoomTo', { back: true }, { at: 1.5 }), id: 'n' }]), cam = (t: number) => { const c = evaluateCamera(moment(p, t), t); return [c.x, c.y, c.zoom].map((v) => Number(v)) }
  expect(cam(0)).toEqual([0, 0, 1])
  expect(cam(1.4)).toEqual(cam(1))
  expect(cam(2.5)).toEqual([expect.closeTo(0, 9), expect.closeTo(0, 9), expect.closeTo(1, 9)])
  expect(brokenUses(e, '', p)).toEqual([])
})
test('the camera moves sit in the camera, and a flat layer cannot be zoomed to', () => {
  expect(brokenUses(e, '', zoomed({}, { is3D: false }))[0]!.problem).toMatch(/3D/)
  expect(brokenUses(e, '', zoomed({ to: 'gone' }))[0]!.problem).toMatch(/"gone"/)
  expect(brokenUses(e, '', scene([box('#ffffff', { moves: [use('zoomTo')] })]))[0]!.problem).toMatch(/camera/)
})
test('a 3D layer that is zoomed to and follows a flat one does not hang', () => {
  const p = zoomed({ to: 'detail' }, { moves: [use('follow', { layer: 'dot' })] })
  p.scenes[0]!.layers.push(...scene([box('#ffffff', { id: 'dot', moves: [use('follow', { layer: 'page' })] })]).scenes[0]!.layers)
  expect(() => renderFrame(e, '', p, 0.5)).not.toThrow()
})
test('motion blur sees the camera move', () => expect(maxDiff(renderFrame(e, '', zoomed(), 0.4, { blurSamples: 4 }), renderFrame(e, '', zoomed(), 0.4))).toBeGreaterThan(10))

const typed = (params: object, t: number) => {
  const p = moveScene([use('typing', params, { at: 0.5, duration: 2 })], { text: 'Ship it now' }), l = p.scenes[0]!.layers[0] as TextLayer
  return evaluateMoves(l, layoutText(e, '', p, l, t), t, 1)
}
test('typing goes letter by letter in an uneven rhythm, the same each time', () => {
  const count = (rhythm: number, t: number) => typed({ rhythm }, t).filter((s) => s.opacity === 1).length
  expect([count(0.5, 0.4), count(0.5, 2.5)]).toEqual([0, 9])
  const steps = (rhythm: number) => { const all: number[] = []; for (let n = 0, was = 0; n <= 220; n++) { const now = count(rhythm, 0.4 + n / 100); if (now > was) all.push(n); was = now } return all.slice(1).map((v, i) => v - all[i]!) }
  expect(Math.max(...steps(0)) - Math.min(...steps(0))).toBeLessThanOrEqual(1)
  expect(Math.max(...steps(0.8)) - Math.min(...steps(0.8))).toBeGreaterThan(4)
  expect(steps(0.8)).toEqual(steps(0.8))
})
test('the caret blinks before and after, and stands behind the last letter while typing', () => {
  const caret = (t: number) => typed({}, t).findIndex((s) => s.caret || s.caretBefore)
  expect(typed({}, 0.45).filter((s) => s.caretBefore)).toHaveLength(1)
  for (const t of [1, 1.4, 1.9, 2.3]) expect(caret(t)).toBe(typed({}, t).filter((s) => s.opacity === 1).length - 1)
  const after = Array.from({ length: 22 }, (_, i) => caret(2.6 + i * 0.05) >= 0)
  expect(new Set(after)).toEqual(new Set([true, false]))
  expect(typed({ caret: false }, 1.4).every((s) => !s.caret && !s.caretBefore)).toBe(true)
})

const SHOWN: [string, () => Project][] = [['cursor', () => desk()], ['press', () => desk({ moves: [use('press')] }, { click: false })], ['cardStack', () => pile({ fan: 5, ease: 'auto' })], ['zoomTo', () => zoomed()]]
test('each of these moves has a reference below', () => expect(layerMoves.map((m) => m.id)).toEqual(expect.arrayContaining(SHOWN.map(([id]) => id))))
test.each(SHOWN)('%s matches its reference images', (id, make) => {
  for (const pct of id === 'press' ? [6, 20] : [25, 85]) matchReference(e, `${id}-${pct}`, renderFrame(e, '', make(), pct / 100), W, H)
})
test('a whole group can be clicked and zoomed to, also by a cursor inside it', () => {
  const card = [{ id: 'g', type: 'group', is3D: true, transform: { x: 90 } }, box('#ffffff', { id: 'a', parent: 'g', width: 100, height: 60, transform: { x: -20 } }), box('#ffffff', { id: 'b', parent: 'g', width: 40, height: 60, transform: { x: 70 } })]
  const p = scene([...card, cursorShape({ id: 'cursor', moves: [use('cursor', { to: 'g' })] })], { ...big, scene: { camera: { moves: [use('zoomTo', { to: 'g', fill: 0.5 }, { at: 1.5 })] } } })
  expect(at(p, 'cursor', 0.8).x).toBeCloseTo(100, 5)
  expect(at(p, 'g', 0.85).scaleX).toBeLessThan(0.97)
  const c = evaluateCamera(moment(p, 2.5), 2.5)
  expect([c.x, c.y, c.zoom]).toEqual([expect.closeTo(100, 5), expect.closeTo(0, 5), expect.closeTo((0.5 * W) / 160, 5)])
  const inside = scene([...card, cursorShape({ id: 'cursor', parent: 'g', transform: { x: 500 }, moves: [use('cursor', { to: 'g' })] })], big)
  expect(at(inside, 'cursor', 0.8).x + 500).toBeCloseTo(10, 5)
})
