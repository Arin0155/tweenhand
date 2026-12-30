import { focusBlur, viewOf } from '../../src/engine/camera.ts'
import { renderFrame } from '../../src/engine/render.ts'
import { box, maxDiff, pixel, scene, testEngine } from '../helpers/image.ts'

const e = await testEngine()
const draw = (layers: object[], camera: object = {}, t = 0) => renderFrame(e, '', scene(layers, { scene: { camera } }), t)
const centre = (f: Uint8Array, ch: 0 | 1 | 2) => {
  let sum = 0, n = 0
  for (let i = 0; i < f.length; i += 4) if (f[i + ch]! > 128 && f[i + ((ch + 1) % 3)]! < 128) [sum, n] = [sum + ((i / 4) % 100), n + 1]
  return n ? sum / n : null
}

test('the default camera draws a 3D layer at z=0 exactly like a 2D layer', () => {
  const l = { transform: { x: 7, y: -12, rotation: 20, scaleX: 1.5 } }
  expect(maxDiff(draw([box('#ff0000', { ...l, is3D: true })]), draw([box('#ff0000', l)]))).toBeLessThanOrEqual(1)
})
test('moving the camera shifts a near layer more than a far one', () => {
  const layers = [box('#0000ff', { is3D: true, transform: { z: 200, y: -20 } }), box('#ff0000', { is3D: true, transform: { z: -40, y: 20 } })]
  const a = draw(layers), b = draw(layers, { x: 20 })
  const near = centre(a, 0)! - centre(b, 0)!, far = centre(a, 2)! - centre(b, 2)!
  expect(near).toBeGreaterThan(far + 5)
  expect(far).toBeGreaterThan(2)
})
test('2D layers ignore the camera', () => {
  expect(maxDiff(draw([box('#ff0000')], { x: 30, zoom: 2 }), draw([box('#ff0000')]))).toBe(0)
})
test('zoom enlarges about the centre and tilt gives perspective', () => {
  const l = [box('#ff0000', { is3D: true })]
  expect(pixel(draw(l, { zoom: 2 }), 100, 33, 50)[0]).toBe(255)
  const wide = [box('#ff0000', { is3D: true, width: 60, height: 60 })], f = draw(wide, { tiltY: 50 })
  const tall = (x: number) => Array.from({ length: 100 }, (_, y) => pixel(f, 100, x, y)[0]).filter((v) => v > 128).length
  expect(Math.abs(tall(36) - tall(63))).toBeGreaterThan(5)
})
test('3D layers draw far to near, whatever their list order', () => {
  const near = box('#ff0000', { is3D: true, transform: { z: -10 } }), far = box('#0000ff', { is3D: true, transform: { z: 10 } })
  expect(pixel(draw([near, far]), 100, 50, 50)).toEqual([255, 0, 0])
  expect(pixel(draw([far, near]), 100, 50, 50)).toEqual([255, 0, 0])
})
test('a 2D layer between 3D layers keeps its place', () => {
  const three = (color: string, z: number) => box(color, { is3D: true, transform: { z } })
  expect(pixel(draw([three('#ff0000', -10), box('#00ff00'), three('#0000ff', 10)]), 100, 50, 50)).toEqual([0, 0, 255])
})
test('a layer behind the camera is skipped', () => {
  const f = draw([box('#ff0000', { is3D: true, width: 2000, height: 2000, transform: { z: -500 } })])
  expect(f.every((v, i) => i % 4 === 3 || v === 0)).toBe(true)
})
test('children of a 3D group move with it in depth', () => {
  const f = draw([{ type: 'group', is3D: true, transform: { z: -69 } }, box('#ff0000', { parent: 'l0' })])
  expect(pixel(f, 100, 35, 50)[0]).toBe(255) // twice as near, twice as big
})

const lens = (camera: object) => {
  const p = scene([], { width: 1920, height: 1080, scene: { camera } })
  return [0, 400, 800].map((z) => focusBlur(p, viewOf(p.scenes[0]!.camera, 0), z / ((1920 * 50) / 36) + 1))
}
test('the layer in focus is sharp, others blur more the further they are', () => {
  const b = lens({ focus: 0, aperture: 40 })
  expect(b[0]).toBe(0), expect(b[1]).toBeGreaterThan(1), expect(b[2]).toBeGreaterThan(b[1]!)
  expect(lens({ focus: 300 })).toEqual([0, 0, 0])
})
test('moving the focus is a pull', () => {
  const b = lens({ focus: 800, aperture: 40 })
  expect(b[2]).toBeCloseTo(0), expect(b[0]).toBeGreaterThan(b[1]!)
})
/** How many pixels of a row are neither the box nor the background. */
const soft = (f: Uint8Array, y: number) => Array.from({ length: 100 }, (_, x) => pixel(f, 100, x, y)[0]).filter((v) => v > 12 && v < 243).length
test('only 3D layers go out of focus, also those in a group, and flat ones stay sharp', () => {
  const at = (y: number, more: object) => box('#ffffff', { transform: { y, z: 0 }, ...more })
  const f = draw([at(-30, { is3D: true }), at(0, { is3D: true, transform: { y: 0, z: 60 } }), at(30, {})], { aperture: 20 })
  expect([20, 80].map((y) => soft(f, y))).toEqual([0, 0])
  expect(soft(f, 50)).toBeGreaterThan(8)
  expect(soft(draw([{ type: 'group', id: 'g', is3D: true, transform: { z: 60 } }, at(0, { parent: 'g' })], { aperture: 20 }), 50)).toBeGreaterThan(8)
})
test('a pull of focus can have keyframes', () => {
  const layers = [box('#ffffff', { is3D: true, transform: { z: 60 } })], camera = { aperture: 20, focus: { keys: [{ t: 0, v: 0, ease: 'linear' }, { t: 1, v: 60, ease: 'linear' }] } }
  expect(soft(draw(layers, camera, 0), 50)).toBeGreaterThan(8), expect(soft(draw(layers, camera, 1), 50)).toBeLessThanOrEqual(2)
})
test('a wall that is out of focus and wider than the frame does not fade at the edges of the picture', () => {
  const f = draw([box('#ffffff', { is3D: true, width: 1000, height: 1000, transform: { z: 200 } })], { aperture: 40 })
  for (const [x, y] of [[0, 0], [99, 50], [50, 99], [50, 50]] as const) expect(pixel(f, 100, x, y)[0]).toBeGreaterThan(250)
})
