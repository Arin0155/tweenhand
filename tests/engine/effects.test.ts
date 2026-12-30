import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { allEffects, checkEffectUse } from '../../src/catalog/effects/index.ts'
import type { Effect } from '../../src/catalog/types.ts'
import { loadProjectEffects } from '../../src/engine/effects.ts'
import { valueAt } from '../../src/engine/animate.ts'
import { testEffect } from '../../src/engine/effect-test.ts'
import { renderFrame } from '../../src/engine/render.ts'
import { box, effectScene, matchReference, maxDiff, meanDiff, pixel, scene, testEngine } from '../helpers/image.ts'

const e = await testEngine()
const W = 480, H = 200, demo = effectScene
const custom = (sksl: string, params: Effect['params'] = []) => ({ id: 'mine', name: 'Mine', description: '', tags: [], params, sksl })
const folder = (files: Record<string, string>) => {
  const dir = mkdtempSync(join(tmpdir(), 'charm-'))
  mkdirSync(join(dir, 'effects'))
  for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, 'effects', f), text)
  return dir
}

test.each(allEffects.map((x) => x.id))('%s changes the picture and matches its reference image', (id) => {
  const f = renderFrame(e, '', demo([{ id: 'x', effect: id, params: id === 'adjust' ? { hue: 90, contrast: 0.4 } : {} }]), 0.5) // adjust changes nothing by itself
  expect(meanDiff(f, renderFrame(e, '', demo([]), 0.5))).toBeGreaterThan(0.3)
  matchReference(e, `effect-${id}`, f, W, H)
})
test.each(['blur', 'directionalBlur', 'zoomBlur', 'glow'])('%s leaves the edges of a full-frame picture solid', (id) => {
  const f = renderFrame(e, '', scene([box('#ffffff', { width: 100, height: 100, effects: [{ id: 'x', effect: id }] })]), 0)
  expect(pixel(f, 100, 0, 0)[0]).toBeGreaterThan(250)
})
test('an effect setting can be animated', () => {
  const amount = { keys: [{ t: 0, v: 0, ease: 'linear' }, { t: 1, v: 40, ease: 'linear' }] }
  const p = demo([{ id: 'x', effect: 'blur', params: { amount } }])
  expect(maxDiff(renderFrame(e, '', p, 0), renderFrame(e, '', demo([]), 0))).toBeLessThanOrEqual(1)
  expect(meanDiff(renderFrame(e, '', p, 0), renderFrame(e, '', p, 0.9))).toBeGreaterThan(2)
})
test('effect settings are checked by name and range, keys included', () => {
  expect(checkEffectUse(allEffects, { id: 'x', effect: 'blur', params: { amout: 1 } })).toMatch(/amout.*amount/s)
  expect(checkEffectUse(allEffects, { id: 'x', effect: 'blur', params: { amount: { keys: [{ t: 0, v: -4, ease: 'linear' }] } } })).toMatch(/between/)
  expect(checkEffectUse(allEffects, { id: 'x', effect: 'nope', params: {} })).toMatch(/glow/)
  expect(checkEffectUse(allEffects, { id: 'x', effect: 'blur', params: { amount: 4 } })).toBeNull()
})
test('a custom effect gets its settings, colours and time', () => {
  const dir = folder({
    'tint.json': JSON.stringify({ name: 'Tint', params: [{ name: 'level', label: 'Level', type: 'number', default: 1, min: 0, max: 1 }, { name: 'tone', label: 'Tone', type: 'color', default: '#00ff00' }] }),
    'tint.sksl': 'uniform shader image; uniform float level; uniform float4 tone; half4 main(float2 p) { half4 c = image.eval(p); return half4(tone.rgb * level, 1) * c.a; }',
  })
  const f = renderFrame(e, dir, scene([box('#ff0000', { effects: [{ id: 'x', effect: 'tint', params: { level: 0.5 } }] })]), 0)
  const [r, g, b] = pixel(f, 100, 50, 50)
  expect([r, b]).toEqual([0, 0])
  expect(Math.abs(g - 127.5)).toBeLessThan(1)
  expect(pixel(f, 100, 10, 10)).toEqual([0, 0, 0])
})
test('a custom effect works in project pixels at every scale', () => {
  const dir = folder({ 'half.json': '{"name":"Half","params":[]}', 'half.sksl': 'uniform shader image; uniform float2 size; half4 main(float2 p) { return p.x < size.x / 2 ? image.eval(p) : half4(0); }' })
  const p = scene([box('#ff0000', { width: 100, height: 100, effects: [{ id: 'x', effect: 'half' }] })])
  const f = renderFrame(e, dir, p, 0, { scale: 0.5 })
  expect([pixel(f, 50, 23, 10)[0], pixel(f, 50, 26, 10)[0]]).toEqual([255, 0])
})
test('a custom effect with a syntax error returns the Skia message', async () => {
  const r = await testEffect(custom('half4 main(float2 p) { return nope; }'))
  expect(r).toMatchObject({ ok: false, message: expect.stringContaining("unknown identifier 'nope'") })
})
test('a custom effect with a setting nobody declared is refused', async () => {
  const r = await testEffect(custom('uniform float mystery; half4 main(float2 p) { return half4(mystery); }'))
  expect(r).toMatchObject({ ok: false, message: expect.stringContaining('mystery') })
})
test('a good custom effect is accepted', async () => {
  expect(await testEffect(custom('uniform shader image; half4 main(float2 p) { return image.eval(p); }'))).toEqual({ ok: true })
})
test('a custom effect that never finishes in time is refused within 6 seconds', async () => {
  const slow = 'half4 main(float2 p) { float s = 0; for (int i = 0; i < 1000; i++) { for (int j = 0; j < 1000; j++) { s += sin(p.x * float(i) + float(j)); } } return half4(s); }'
  const began = performance.now(), r = await testEffect(custom(slow))
  expect(r).toMatchObject({ ok: false, message: expect.stringMatching(/slow|too large|complex/i) })
  expect(performance.now() - began).toBeLessThan(6000)
})
test('a project with a broken effect still renders the layer without it', () => {
  const dir = folder({ 'bad.json': '{"name":"Bad","params":[]}', 'bad.sksl': 'nonsense', 'worse.json': '{"name":' })
  const f = renderFrame(e, dir, scene([box('#ff0000', { effects: [{ id: 'x', effect: 'bad' }, { id: 'y', effect: 'gone' }] })]), 0)
  expect(pixel(f, 100, 50, 50)).toEqual([255, 0, 0])
  expect(loadProjectEffects(e, dir).errors.map((x) => x.id).sort()).toEqual(['bad', 'worse'])
})
test.each([['blur', 'amount', 100], ['colorSplit', 'amount', 60], ['directionalBlur', 'length', 200], ['glow', 'radius', 100]])('%s springing past 0 does not cut into the layer', (effect, setting, from) => {
  const v = { keys: [{ t: 0, v: from, ease: { spring: { stiffness: 320, damping: 15, mass: 1 } } }, { t: 1, v: 0, ease: 'linear' as const }] }
  const past = Array.from({ length: 100 }, (_, i) => i / 100).reduce((a, b) => (valueAt(v, b) < valueAt(v, a) ? b : a))
  expect(valueAt(v, past)).toBeLessThan(-1)
  const f = renderFrame(e, '', scene([box('#ffffff', { width: 60, height: 60, effects: [{ id: 'x', effect, params: { [setting]: v } }] })]), past)
  for (const [x, y] of [[21, 21], [78, 78], [50, 21], [21, 50]] as const) expect(pixel(f, 100, x, y)[0]).toBeGreaterThan(250)
})

// ---------- glass and the effects of part B
const W2 = 200, stripes = Array.from({ length: 20 }, (_, i) => box(i % 2 ? '#ffffff' : '#101010', { width: 10, height: 100, transform: { x: i * 10 - 95 } }))
const CLEAR = { blur: 0, bend: 0, edge: 16, tint: '#ffffff00', shine: 0 }
const pane = (params: object, more: object = {}) => box('#ffffff', { id: 'pane', width: 100, height: 60, effects: [{ id: 'g', effect: 'glass', params: { ...CLEAR, ...params } }], ...more })
const wide = (layers: object[], t = 0, o = {}) => renderFrame(e, '', scene(layers, { width: W2 }), t, o)
const same = (a: Uint8Array, b: Uint8Array, x: number, y: number) => Math.abs(pixel(a, W2, x, y)[0] - pixel(b, W2, x, y)[0])
test('glass shows what is behind it, and moves with it', () => {
  const bare = wide(stripes)
  for (const x of [0, 33]) expect(maxDiff(wide([...stripes, pane({}, { transform: { x } })]), bare)).toBeLessThanOrEqual(2)
  const bent = wide([...stripes, pane({ bend: 30 })]), zone = Array.from({ length: 12 }, (_, i) => same(bent, bare, 51 + i, 50))
  expect(Math.max(...zone)).toBeGreaterThan(100)
  for (let x = 80; x < 120; x++) expect(same(bent, bare, x, 50)).toBeLessThanOrEqual(25)
  for (const x of [20, 180]) expect(same(bent, bare, x, 50)).toBe(0)
  const soft = wide([...stripes, pane({ blur: 24 })])
  expect(Math.abs(pixel(soft, W2, 95, 50)[0] - pixel(soft, W2, 105, 50)[0])).toBeLessThan(12)
})
test('glass inside a group sees through to the scene, whatever is done to the group', () => {
  const group = (more: object = {}) => ({ type: 'group', id: 'g', ...more }), sibling = box('#ff0000', { id: 'red', parent: 'g', width: 30 })
  expect(maxDiff(wide([...stripes, group(), pane({ blur: 8, bend: 20 }, { parent: 'g' })]), wide([...stripes, pane({ blur: 8, bend: 20 })]))).toBe(0)
  for (const more of [{}, { transform: { opacity: 0.5 } }, { effects: [{ id: 'a', effect: 'adjust' }] }])
    expect(maxDiff(wide([...stripes, group(more), sibling, pane({}, { parent: 'g' })]), wide([...stripes, group(more), sibling])), JSON.stringify(more)).toBeLessThanOrEqual(3)
})
test('glass that stands still follows what moves behind it while the shutter is open', () => {
  const ball = box('#ff0000', { transform: { x: { keys: [{ t: 0, v: -40, ease: 'linear' }, { t: 0.2, v: 40, ease: 'linear' }] } } })
  expect(maxDiff(wide([ball, pane({})], 0.1, { blurSamples: 6 }), wide([ball], 0.1, { blurSamples: 6 }))).toBeLessThanOrEqual(3)
})
test('colour adjust does nothing by itself', () => {
  // Drawing a picture once more may round a pixel here and there.
  expect(meanDiff(renderFrame(e, '', demo([{ id: 'x', effect: 'adjust' }]), 0.5), renderFrame(e, '', demo([]), 0.5))).toBeLessThan(0.01)
})
test.each([['displace', { amount: 0 }], ['pixelate', { size: 1 }]])('%s does nothing at its zero setting', (effect, params) => {
  expect(maxDiff(renderFrame(e, '', demo([{ id: 'x', effect, params }]), 0.5), renderFrame(e, '', demo([]), 0.5))).toBeLessThanOrEqual(1)
})
test('each colour setting does what its name says', () => {
  const [r, g, b] = [180, 90, 60], of = (params: object) => pixel(renderFrame(e, '', scene([box('#b45a3c', { effects: [{ id: 'x', effect: 'adjust', params }] })]), 0), 100, 50, 50), sum = (c: number[]) => c.reduce((x, y) => x + y, 0)
  expect(sum(of({ brightness: 0.3 }))).toBeGreaterThan(r + g + b + 60)
  const grey = of({ saturation: -1 })
  expect(Math.max(...grey) - Math.min(...grey)).toBeLessThanOrEqual(1)
  const turned = of({ hue: 120 })
  expect(turned[1]).toBeGreaterThan(turned[0]), expect(of({ warmth: 0.5 })[2]).toBeLessThan(b)
  expect(of({ tint: '#0000ff', amount: 1 })).toEqual([0, 0, 255])
  const flat = of({ contrast: -1 })
  expect(Math.max(...flat) - Math.min(...flat)).toBeLessThanOrEqual(1)
})
test('the cells of pixelate stand still while the layer moves', () => {
  const at = (x: number) => renderFrame(e, '', scene([box('#ffffff', { width: 60, height: 60, transform: { x }, effects: [{ id: 'x', effect: 'pixelate', params: { size: 20 } }] })]), 0)
  for (const x of [0, 7]) { // every cell is one colour, wherever the layer is
    const f = at(x)
    for (let cx = 10; cx < 90; cx += 20) expect(pixel(f, 100, cx + 1, 50)).toEqual(pixel(f, 100, cx + 18, 50))
  }
})
test('a colour of the point gradient goes where its point goes', () => {
  const point = (x: number) => renderFrame(e, '', scene([box('#ffffff', { width: 100, height: 100, effects: [{ id: 'x', effect: 'pointGradient', params: { color1: '#ff0000', x1: x, y1: 0.5, color2: '#0000ff', color3: '#0000ff', color4: '#0000ff', color5: '#0000ff', x2: 1 - x, y2: 0.5, x3: 0.5, y3: 1, x4: 0.5, y4: 0, x5: 1 - x, y5: 0 } }] })]), 0)
  expect(pixel(point(0.1), 100, 10, 50)[0]).toBeGreaterThan(200), expect(pixel(point(0.1), 100, 90, 50)[0]).toBeLessThan(80)
  expect(pixel(point(0.9), 100, 90, 50)[0]).toBeGreaterThan(200)
})
test('fine and coarse noise push the picture by the same amount', () => {
  // A trace of a second layer of noise changes nothing, but makes it too fine to be worked out at a quarter of its size.
  const of = (detail: number) => renderFrame(e, '', demo([{ id: 'x', effect: 'displace', params: { size: 30, detail, amount: 60 } }]), 0.5)
  expect(meanDiff(of(1), of(1.0001))).toBeLessThan(1)
})
test.each([['glass', {}], ['glass', { blur: 0, bend: 60, edge: 80 }], ['displace', {}], ['pixelate', { round: true }], ['pointGradient', { drift: 0.6 }], ['adjust', { contrast: 0.3, saturation: 0.6, hue: 40 }]])('%s %j over a picture matches its reference image', (effect, params) => {
  const at = (t: number) => renderFrame(e, '', scene([
    box('#3a5bff', { shape: 'ellipse', width: 170, height: 170, transform: { x: { keys: [{ t: 0, v: -160, ease: 'linear' }, { t: 1, v: -40, ease: 'linear' }] } } }), box('#ff5c8a', { width: 220, height: 24, transform: { x: 90, y: -50 } }), box('#ffd166', { width: 220, height: 24, transform: { x: 90, y: 40 } }),
    box('#66ddaa', { width: 300, height: 130, radius: 36, effects: [{ id: 'x', effect, params }] }),
  ], { width: W, height: H, scene: { background: { kind: 'solid', color: '#14161f' } } }), t)
  for (const t of [0.1, 0.8]) matchReference(e, `look-${effect}${Object.keys(params).map((k) => `-${k}`).join('')}-${t * 10}`, at(t), W, H)
})
