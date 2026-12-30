import type { Project } from '../../src/document/schema.ts'
import { renderFrame } from '../../src/engine/render.ts'
import { box, maxDiff, pixel, scene, testEngine } from '../helpers/image.ts'

const e = await testEngine()
const blur = (p: Project, t: number, blurSamples = 16) => renderFrame(e, '', p, t, { blurSamples })
const slide = (more: object = {}) => box('#ffffff', { width: 10, height: 10, transform: { x: { keys: [{ t: 0, v: -40, ease: 'linear' }, { t: 0.2, v: 80, ease: 'linear' }] } }, ...more })
/** Width of everything lit on the middle row. */
const span = (f: Uint8Array, y = 50) => Array.from({ length: 100 }, (_, x) => pixel(f, 100, x, y)[0]).filter((v) => v > 3).length

test('blur of a moving bar spans its travel within half a frame', () => {
  // 600 px/s at 30 fps is 20 px a frame, so 10 px while the shutter is open.
  expect(span(blur(slide1(), 0.1))).toBeGreaterThanOrEqual(18)
  expect(span(blur(slide1(), 0.1))).toBeLessThanOrEqual(21)
  expect(span(blur(slide1(), 0.1, 1))).toBeLessThanOrEqual(11)
})
const slide1 = () => scene([slide()])
test('blur keeps the brightness of the light: half covered is mid light, not mid grey', () => {
  const f = blur(slide1(), 0.1), edge = Array.from({ length: 100 }, (_, x) => pixel(f, 100, x, 50)[0])
  expect(edge.some((v) => v > 170 && v < 205)).toBe(true) // half the light is sRGB 188
})
test('blur of a still frame equals the unblurred frame within 1/255', () => {
  const p = scene([box('#c06030', { effects: [{ id: 'g', effect: 'glow' }] }), box('#3060c0', { transform: { x: 25, rotation: 30 } })])
  expect(maxDiff(blur(p, 0.5), blur(p, 0.5, 1))).toBeLessThanOrEqual(1)
})
test('a layer with motionBlur false stays sharp while another blurs', () => {
  const low = { ...(slide() as { transform?: object }).transform, y: 30 }, p = scene([slide(), slide({ motionBlur: false, transform: low })])
  const f = blur(p, 0.1)
  expect(span(f, 50)).toBeGreaterThan(16)
  expect(span(f, 80)).toBeLessThanOrEqual(11)
})
test('camera movement and moves blur too', () => {
  const x = { keys: [{ t: 0, v: 0, ease: 'linear' }, { t: 0.1, v: 60, ease: 'linear' }] }
  const cam = scene([box('#ffffff', { is3D: true, width: 10 })], { scene: { camera: { x } } })
  expect(span(blur(cam, 0.04))).toBeGreaterThan(16)
  const text = scene([{ type: 'text', text: 'I', font: 'Arimo', size: 60, moves: [{ id: 'm', move: 'explode', duration: 0.3 }] }])
  expect(maxDiff(blur(text, 0.1), blur(text, 0.1, 1))).toBeGreaterThan(40)
})
test('blur never mixes frames from two scenes across a cut', () => {
  const p = scene([], { scene: { background: { kind: 'solid', color: '#ff0000' } } })
  const two = { ...p, scenes: [p.scenes[0]!, { ...p.scenes[0]!, id: 's2', background: { kind: 'solid' as const, color: '#0000ff' } }] }
  expect(pixel(blur(two, 2 - 1 / 30), 100, 5, 5)).toEqual([255, 0, 0])
  expect(pixel(blur(two, 2), 100, 5, 5)).toEqual([0, 0, 255])
})
test('a layer that appears on this frame is fully there', () => {
  const f = blur(scene([box('#ffffff', { start: 1, transform: { rotation: { keys: [{ t: 0, v: 0, ease: 'linear' }, { t: 1, v: 1, ease: 'linear' }] } } })]), 1)
  expect(pixel(f, 100, 50, 50)[0]).toBe(255)
})
test('blurred frames repeat exactly', () => {
  const p = scene([slide({ effects: [{ id: 'g', effect: 'grain' }] })])
  expect(maxDiff(blur(p, 0.1), blur(p, 0.1))).toBe(0)
})
test('still layers with effects cost about as much blurred as not', () => {
  const card = (i: number) => box('#ffffff', { width: 160, height: 100, transform: { x: i * 180 - 360 }, effects: [{ id: 's', effect: 'shadow' }] })
  const mover = slide(), size = { width: 1280, height: 720 }
  const time = (layers: object[], n: number) => {
    const p = scene(layers, size)
    return Math.min(...[1, 2].map(() => {
      const began = performance.now()
      blur(p, 0.1, n)
      return performance.now() - began
    }))
  }
  const cards = [0, 1, 2, 3, 4].map(card)
  const sharp = time([...cards, mover], 1) - time([mover], 1), blurred = time([...cards, mover], 16) - time([mover], 16)
  expect(blurred).toBeLessThan(sharp * 2.5)
})
test('a still layer looks the same whether or not something else moves', () => {
  const still = [box('#3060c0', { width: 30, height: 12, transform: { x: -20, y: 30, rotation: 20, opacity: 0.6 }, effects: [{ id: 's', effect: 'shadow', params: { blur: 6, y: 3 } }] }),
    box('#ff8800', { width: 14, transform: { x: 45, y: 40 }, blend: 'screen' }), box('#00ff00', { masks: [{ id: 'k', path: 'M200 200H210V210H200Z' }] })]
  const alone = blur(scene(still), 0.1), beside = blur(scene([...still, slide({ transform: { x: 0, y: { keys: [{ t: 0, v: -48, ease: 'linear' }, { t: 1, v: -30, ease: 'linear' }] } } })]), 0.1)
  expect(maxDiff(alone.subarray(100 * 60 * 4), beside.subarray(100 * 60 * 4))).toBeLessThanOrEqual(1)
})
const raw = (f: Uint8Array, w: number, x: number, y: number) => [...f.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)]
test('without the background, blurred edges keep their colour and turn see-through', () => {
  const f = renderFrame(e, '', slide1(), 0.1, { blurSamples: 16, clear: true }), row = Array.from({ length: 100 }, (_, x) => raw(f, 100, x, 50))
  expect(row.filter((p) => p[3]! > 10 && p[3]! < 245).length).toBeGreaterThan(6)
  for (const [r, g, b, a] of row) if (a! > 0) expect(Math.min(r!, g!, b!)).toBeGreaterThanOrEqual(254)
  expect(row[0]).toEqual([0, 0, 0, 0])
})
test('see-through also between two scenes, and with layers across all scenes', () => {
  const p = scene([slide()], { scene: { background: { kind: 'solid', color: '#ff0000' }, transition: { type: 'dissolve', duration: 0.4 } } })
  const two = { ...p, scenes: [p.scenes[0]!, { ...p.scenes[0]!, id: 's2', layers: [], transition: null }] }, f = renderFrame(e, '', two, 1.8, { blurSamples: 4, clear: true })
  expect(raw(f, 100, 2, 2)[3]).toBe(0)
})
test('a long gradient has no bands in 1080p', () => {
  const ramp = { kind: 'linear', to: [1, 0], stops: [{ at: 0, color: '#000000' }, { at: 1, color: '#404040' }] }
  // So fast that the fine dots of the 16 pictures cancel each other out: what is left is smooth, and has to be rounded well.
  const p = scene([box('#000000', { width: 6000, height: 200, fill: ramp, transform: { x: { keys: [{ t: 0, v: -20000, ease: 'linear' }, { t: 1, v: 20000, ease: 'linear' }] } } })], { width: 1920, height: 16 }), f = blur(p, 0.5)
  const column = Array.from({ length: 1920 }, (_, x) => Array.from({ length: 8 }, (_, y) => pixel(f, 1920, x, y)[1]!).reduce((a, b) => a + b))
  // The pattern repeats after 8 px, so this is what an eye sees around each place.
  const seen = column.slice(8).map((_, x) => column.slice(x, x + 8).reduce((a, b) => a + b))
  let run = 1, longest = 1
  for (let x = 1; x < seen.length; x++) longest = Math.max(longest, (run = seen[x] === seen[x - 1] ? run + 1 : 1))
  expect(longest).toBeLessThanOrEqual(9)
})
