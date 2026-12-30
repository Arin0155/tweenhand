import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { reviewProject } from '../../src/claude/check.ts'
import { parseProject } from '../../src/document/schema.ts'
import { renderFrame } from '../../src/engine/render.ts'
import { box, FONT, maxDiff, pixel, testEngine } from '../helpers/image.ts'

const e = await testEngine()
const solid = (color: string) => ({ kind: 'solid', color }), RED = [255, 0, 0], GREEN = [0, 255, 0], BLUE = [0, 0, 255]
type Raw = { id: string; layers?: object[]; [more: string]: unknown }
const named = (layers: object[] = []) => layers.map((l, i) => ({ name: 'L', id: `x${i}`, ...l }))
const make = (scenes: Raw[], across: object[] = [], more: object = {}) =>
  parseProject({ version: 2, name: 'T', width: 100, height: 100, fps: 30, fonts: { Arimo: FONT }, scenes: scenes.map((s) => ({ duration: 2, ...s, layers: named(s.layers).map((l) => ({ ...l, id: `${s.id}-${l.id}` })) })), overlay: { layers: named(across).map((l) => ({ ...l, id: `o-${l.id}` })), ...more } })
const draw = (p: ReturnType<typeof make>, t = 0.5, o = {}) => renderFrame(e, dir, p, t, o)
const at = (f: Uint8Array, x: number, y = 50) => pixel(f, 100, x, y)
const full = (color: string, more: object = {}) => box(color, { width: 100, height: 100, ...more })
// Turns the picture into its negative, so that every pixel tells whether it was reached.
const dir = mkdtempSync(join(tmpdir(), 'overlay-')), invert = { id: 'fx', effect: 'negative' }
mkdirSync(join(dir, 'effects'))
writeFileSync(join(dir, 'effects/negative.json'), JSON.stringify({ name: 'Negative' }))
writeFileSync(join(dir, 'effects/negative.sksl'), 'uniform shader image;\nhalf4 main(float2 p) { half4 c = image.eval(p); return half4(c.a - c.rgb, c.a); }')

const push = { type: 'push', duration: 0.6 }
test('a layer across all scenes stays through the cut and through a transition', () => {
  const two = (transition: object | null) => make([{ id: 'a', background: solid('#ff0000'), transition }, { id: 'b', background: solid('#00ff00') }], [box('#0000ff')])
  for (const p of [two(null), two(push)]) for (const t of [0, 1.9, 2, 2.1, 3.9]) expect(at(draw(p, t), 50)).toEqual(BLUE)
  expect(at(draw(two(push), 1.9), 50, 5)).not.toEqual(BLUE)
})
test('it keeps its own time, in seconds of the video', () => {
  const p = make([{ id: 'a' }, { id: 'b' }], [box('#0000ff', { start: 1, end: 3, transform: { x: { keys: [{ t: 0, v: -40, ease: 'linear' }, { t: 2, v: 40, ease: 'linear' }] } } })])
  expect([0.9, 3.1].map((t) => at(draw(p, t), 50))).toEqual([[0, 0, 0], [0, 0, 0]])
  expect([at(draw(p, 1.05), 12), at(draw(p, 2), 50), at(draw(p, 2.9), 86)]).toEqual([BLUE, BLUE, BLUE])
})
test('a layer marked behind shows only where the scene has no background', () => {
  const p = (background: object | null) => make([{ id: 'a', background, layers: [box('#00ff00', { transform: { x: -30 } })] }], [full('#0000ff', { behind: true })])
  expect([at(draw(p(solid('#ff0000'))), 50), at(draw(p(solid('#ff0000'))), 20)]).toEqual([RED, GREEN])
  expect([at(draw(p(null)), 50), at(draw(p(null)), 20)]).toEqual([BLUE, GREEN])
  // Without anything behind it, a scene without a background is black.
  expect(at(draw(make([{ id: 'a', background: null }])), 50)).toEqual([0, 0, 0])
})
test.each(['push', 'maskWipe', 'zoomThrough', 'blur', 'lightSweep', 'matchMove'])('what lies behind stands still during %s', (type) => {
  const p = make([{ id: 'a', background: null, layers: [box('#ff0000')], transition: { type, duration: 1, params: type === 'lightSweep' ? { width: 0.05 } : type === 'blur' ? { amount: 8 } : {} } }, { id: 'b', background: null, layers: [box('#00ff00')] }], [full('#0000ff', { behind: true })])
  // The light itself passes this corner in the second half.
  for (const t of [1.51, 1.75, 2, ...(type === 'lightSweep' ? [] : [2.25, 2.49])]) for (const y of [2, 98]) expect(at(draw(p, t), 90, y)).toEqual(BLUE)
})
test('a scene that leaves does not show through the one that covers it, nor stay when there is no background', () => {
  const p = make([{ id: 'a', background: null, layers: [full('#ff0000')], transition: { type: 'blur', duration: 1, params: { amount: 0 }, ease: 'linear' } }, { id: 'b', background: null }], [full('#0000ff', { behind: true })])
  const [r, , b] = at(draw(p, 2.25), 50)
  expect(Math.abs(r - 64)).toBeLessThanOrEqual(2), expect(Math.abs(b - 191)).toBeLessThanOrEqual(2)
  const wipe = make([{ id: 'a', background: null, layers: [full('#ff0000')], transition: { type: 'maskWipe', duration: 1, ease: 'linear' } }, { id: 'b', background: null }], [full('#0000ff', { behind: true })])
  expect([at(draw(wipe, 2), 20), at(draw(wipe, 2), 80)]).toEqual([BLUE, RED])
})

const adjust = (more: object = {}) => ({ type: 'adjustment', effects: [invert], ...more })
const white = [255, 255, 255], black = [0, 0, 0]
test('an adjustment layer changes what is under it, not what is over it', () => {
  const p = make([{ id: 'a', background: solid('#000000'), layers: [box('#ffffff', { transform: { x: -30 } }), adjust(), box('#ffffff', { transform: { x: 30 } })] }])
  expect([20, 50, 80].map((x) => at(draw(p), x))).toEqual([black, white, white])
  const without = make([{ id: 'a', background: solid('#000000'), layers: [box('#ffffff', { transform: { x: -30 } }), adjust({ effects: [] }), box('#ffffff', { transform: { x: 30 } })] }])
  expect([20, 50, 80].map((x) => at(draw(without), x))).toEqual([white, black, white])
})
test('its masks, opacity and matte limit it', () => {
  const p = (more: object, others: object[] = []) => make([{ id: 'a', background: solid('#000000'), layers: [...others, adjust(more)] }])
  const [half] = at(draw(p({ transform: { opacity: 0.5 } })), 50)
  expect(Math.abs(half - 128)).toBeLessThanOrEqual(1)
  const masked = draw(p({ masks: [{ id: 'k', path: 'M0 0H50V100H0Z' }] }))
  expect([at(masked, 20), at(masked, 80)]).toEqual([white, black])
  const matted = draw(p({ matte: { layer: 'a-m' } }, [box('#ffffff', { id: 'm', width: 50, height: 100, transform: { x: -25 } })]))
  expect([at(matted, 20), at(matted, 80)]).toEqual([white, black])
  expect(at(draw(p({ start: 1 })), 50)).toEqual(black)
})
test('inside a group it reaches only that group', () => {
  const p = make([{ id: 'a', background: solid('#000000'), layers: [box('#ffffff', { transform: { x: -30 } }), { type: 'group', id: 'g' }, box('#ffffff', { parent: 'a-g', transform: { x: 30 } }), adjust({ parent: 'a-g' })] }])
  expect([20, 50, 80].map((x) => at(draw(p), x))).toEqual([white, black, black])
})
test('across all scenes it reaches every scene, and a transition too', () => {
  const p = make([{ id: 'a', background: solid('#000000'), transition: push }, { id: 'b', background: solid('#ffffff') }], [adjust()])
  expect([at(draw(p, 1), 50), at(draw(p, 3), 50), at(draw(p, 2), 10), at(draw(p, 2), 90)]).toEqual([white, black, white, black])
})
test('in a scene without a background it reaches what lies behind, and nothing jumps when a transition begins', () => {
  const p = make([{ id: 'a', background: null, layers: [adjust()], transition: { type: 'blur', duration: 1, params: { amount: 0 }, ease: 'linear' } }, { id: 'b', background: null }], [full('#ffffff', { behind: true })])
  expect(at(draw(p, 1), 50)).toEqual(black)
  expect(maxDiff(draw(p, 1.499), draw(p, 1.501))).toBeLessThanOrEqual(2)
  expect(maxDiff(draw(p, 2.499), draw(p, 2.501))).toBeLessThanOrEqual(2)
})
test('motion blur reaches layers across all scenes and what an adjustment changes', () => {
  const run = { x: { keys: [{ t: 0, v: -40, ease: 'linear' }, { t: 0.2, v: 40, ease: 'linear' }] } }
  const soft = (f: Uint8Array) => Array.from({ length: 100 }, (_, x) => at(f, x)[2]).filter((v) => v > 10 && v < 245).length
  const moving = make([{ id: 'a' }], [box('#0000ff', { transform: run })])
  expect(soft(draw(moving, 0.1, { blurSamples: 8 }))).toBeGreaterThan(soft(draw(moving, 0.1)) + 3)
  const under = make([{ id: 'a', background: solid('#000000'), layers: [box('#ffffff', { transform: run }), adjust()] }])
  expect(soft(draw(under, 0.1, { blurSamples: 8 }))).toBeGreaterThan(soft(draw(under, 0.1)) + 3)
  expect(at(draw(under, 0.1, { blurSamples: 8 }), 5)).toEqual(white)
})
test('check reads the words across all scenes too', () => {
  const words = (text: string, more: object) => ({ type: 'text', text, font: 'Arimo', size: 14, ...more })
  const p = make([{ id: 'a', background: solid('#000000') }, { id: 'b', background: solid('#777777') }], [words('Dark words', { start: 2.1, fill: solid('#666666') }), words('Blink', { start: 0, end: 0.3, transform: { y: -30 } })])
  const found = reviewProject(e, '', p).map((f) => [f.rule, f.layer])
  expect(found).toEqual(expect.arrayContaining([['contrast', 'o-x0'], ['reading', 'o-x1']]))
  // A line that stands across the cut covers words of the second scene.
  const q = make([{ id: 'a' }, { id: 'b', layers: [words('Second', { transform: { x: 2 } })] }], [words('Across', {})])
  expect(reviewProject(e, '', q)).toEqual(expect.arrayContaining([expect.objectContaining({ rule: 'overlap', time: expect.closeTo(2, 1) })]))
})
test('check sees what lies behind a scene without a background', () => {
  const words = { type: 'text', text: 'Plain', font: 'Arimo', size: 24, fill: solid('#ffffff') }
  const p = (color: string) => make([{ id: 'a', background: null, layers: [words] }, { id: 'b' }], [full(color, { behind: true })])
  expect(['#eeeeee', '#222222'].map((c) => reviewProject(e, '', p(c)).some((f) => f.rule === 'contrast'))).toEqual([true, false])
})
