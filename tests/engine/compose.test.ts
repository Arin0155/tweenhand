import { renderFrame } from '../../src/engine/render.ts'
import { box, maxDiff, pixel, scene, testEngine } from '../helpers/image.ts'

const e = await testEngine()
const RED = [255, 0, 0], BLACK = [0, 0, 0]
const draw = (layers: object[], t = 0) => renderFrame(e, '', scene(layers), t)
const at = (f: Uint8Array, x: number, y = 50) => pixel(f, 100, x, y)
const full = (color: string, more: object = {}) => box(color, { width: 100, height: 100, ...more })
const left = 'M0 0H50V100H0Z', middle = 'M25 0H75V100H25Z'

test('add, subtract and intersect masks keep the expected pixels', () => {
  const masks = (...m: object[]) => draw([full('#ff0000', { masks: m.map((x, i) => ({ id: `k${i}`, ...x })) })])
  const row = (f: Uint8Array) => [10, 40, 60, 90].map((x) => at(f, x)[0])
  expect(row(masks({ path: left }))).toEqual([255, 255, 0, 0])
  expect(row(masks({ path: left }, { path: middle }))).toEqual([255, 255, 255, 0])
  expect(row(masks({ path: left }, { path: middle, mode: 'subtract' }))).toEqual([255, 0, 0, 0])
  expect(row(masks({ path: left }, { path: middle, mode: 'intersect' }))).toEqual([0, 255, 0, 0])
  expect(row(masks({ path: left, mode: 'subtract' }))).toEqual([0, 0, 255, 255])
})
test('feather 20 gives a gradual edge, feather 0 a hard one', () => {
  const mask = (feather: number) => draw([full('#ff0000', { masks: [{ id: 'k', path: left, feather }] })])
  const greys = (f: Uint8Array) => Array.from({ length: 60 }, (_, i) => at(f, 20 + i)[0]).filter((v) => v > 5 && v < 250).length
  expect(greys(mask(0))).toBeLessThanOrEqual(1)
  expect(greys(mask(20))).toBeGreaterThan(15)
})
test('a mask scales about its own centre and moves with x', () => {
  const f = draw([full('#ff0000', { masks: [{ id: 'k', path: 'M40 40H60V60H40Z', scale: 2, x: 10 }] })])
  expect([at(f, 38), at(f, 42), at(f, 78), at(f, 82)]).toEqual([BLACK, RED, RED, BLACK])
})
test('alpha, luma and inverted mattes reveal the expected half', () => {
  const half = (o: object, color = '#ffffff') => draw([box(color, { width: 50, height: 100, transform: { x: -25 } }), full('#ff0000', { matte: { layer: 'l0', ...o } })])
  expect([at(half({}), 20), at(half({}), 80)]).toEqual([RED, BLACK])
  expect([at(half({ invert: true }), 20), at(half({ invert: true }), 80)]).toEqual([BLACK, RED])
  expect(at(half({ mode: 'luma' }), 20)).toEqual(RED)
  expect(at(half({ mode: 'luma' }, '#000000'), 20)).toEqual(BLACK)
})
test('a matte layer is drawn as well when it is asked to be', () => {
  const lit = (more: object) => draw([box('#00ff00', { width: 40, transform: { x: -30 } }), full('#ff0000', { width: 20, transform: { x: -20 }, matte: { layer: 'l0', ...more } })]), row = (f: Uint8Array) => [at(f, 10), at(f, 30), at(f, 60)]
  expect(row(lit({ show: true }))).toEqual([[0, 255, 0], RED, BLACK])
  expect(row(lit({}))).toEqual([BLACK, RED, BLACK])
})
test('a matte layer is not drawn on its own', () => {
  const f = draw([box('#00ff00', { transform: { x: -30 } }), box('#ff0000', { transform: { x: 30 }, matte: { layer: 'l0' } })])
  expect(f.every((v, i) => (i % 4 === 3 ? v === 255 : v === 0))).toBe(true)
})
test('a group with opacity .5 fades as one image, without overlap showing', () => {
  const kids = [box('#ff0000', { parent: 'l0', transform: { x: -5 } }), box('#ff0000', { parent: 'l0', transform: { x: 5 } })]
  const f = draw([{ type: 'group', transform: { opacity: 0.5 } }, ...kids])
  expect(at(f, 50)).toEqual(at(f, 37))
  expect(at(f, 50)[0]).toBeCloseTo(128, -1)
})
test('blend modes mix with what is below', () => {
  const f = draw([full('#808080'), full('#ff0000', { blend: 'multiply' })])
  expect(at(f, 50)).toEqual([128, 0, 0])
  expect(at(draw([full('#404040'), full('#200000', { blend: 'add' })]), 50)).toEqual([96, 64, 64])
})
test('masks, mattes and effects also work on groups and at half scale', () => {
  const p = scene([{ type: 'group', masks: [{ id: 'k', path: 'M-50 -50H0V50H-50Z' }], effects: [{ id: 'f', effect: 'blur', params: { amount: 1 } }] }, full('#ff0000', { parent: 'l0' })])
  const f = renderFrame(e, '', p, 0, { scale: 0.5 })
  expect(pixel(f, 50, 10, 25)[0]).toBe(255)
  expect(pixel(f, 50, 40, 25)[0]).toBe(0)
})
test('masked and faded frames repeat exactly', () => {
  const p = [full('#ff0000', { transform: { opacity: 0.7 }, masks: [{ id: 'k', path: left, feather: 10 }], effects: [{ id: 'g', effect: 'glow' }] })]
  expect(maxDiff(draw(p, 0.5), draw(p, 0.5))).toBe(0)
})
