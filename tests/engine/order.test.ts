import { cameraMatrix, type View } from '../../src/engine/camera.ts'
import { newProject } from '../../src/document/schema.ts'
import { type Mat, multiply, rotate, translate } from '../../src/engine/matrix.ts'
import { inOrder } from '../../src/engine/order.ts'
import { renderFrame } from '../../src/engine/render.ts'
import { box, pixel, scene, testEngine } from '../helpers/image.ts'

const p = newProject({ name: 'T', width: 1920, height: 1080, fps: 30 }), view = (more: Partial<View> = {}): View => ({ x: 0, y: 0, zoom: 1, rotation: 0, tiltX: 0, tiltY: 0, focus: 0, aperture: 0, ...more })
type Thing = [name: string, x: number, y: number, z: number, w: number, h: number, turn?: Mat]
const order = (things: Thing[], cam = view()) => inOrder(things.map(([item, x, y, z, w, h, turn = translate(0, 0)]) => ({ item, size: [w, h], place: multiply(cameraMatrix(p, cam), translate(x, y, z), turn, translate(-w / 2, -h / 2)) }))).join(' ')
const TILTS = Array.from({ length: 25 }, (_, i) => i * 5 - 60)

test('a light standing 40 px in front of a card stays in front when the camera tilts', () => {
  for (const at of [-700, 0, 700]) for (const tilt of TILTS) for (const cam of [view({ tiltX: tilt }), view({ tiltY: tilt })])
    expect(order([['light', at, at / 3, -40, 60, 60], ['card', 0, 0, 0, 1600, 900]], cam), `${at} ${tilt}`).toBe('card light')
})
test('cards side by side keep their order at any tilt', () => {
  const cards: Thing[] = [-600, 0, 600].map((x, i) => [`c${i}`, x, 0, 0, 500, 300])
  for (const tilt of TILTS) for (const cam of [view({ tiltX: tilt }), view({ tiltY: tilt }), view({ tiltX: tilt, tiltY: tilt / 2 })]) expect(order(cards, cam)).toBe('c0 c1 c2')
})
test('layers that cross are ordered by their middles', () => {
  expect(order([['near', 0, 0, 0, 400, 400, rotate('y', 45)], ['far', 0, 0, 50, 400, 400, rotate('y', -45)]])).toBe('far near')
})
test('depth decides for layers that face the camera, and the list for equal depth', () => {
  expect(order([['a', 0, 0, -10, 10, 10], ['b', 0, 0, 10, 10, 10], ['c', 500, 0, 10, 10, 10], ['d', 0, 0, 0, 10, 10]])).toBe('b c d a')
})
test('three that lie over each other in a circle are all drawn, once', () => {
  const blade = (i: number): Thing => [`b${i}`, 200 * Math.cos((i * 2 * Math.PI) / 3), 200 * Math.sin((i * 2 * Math.PI) / 3), 0, 900, 120, multiply(rotate('z', i * 120 + 90), rotate('y', 20))]
  expect(order([blade(0), blade(1), blade(2)]).split(' ').sort()).toEqual(['b0', 'b1', 'b2'])
})
test('a layer seen from its edge, or without a size, breaks nothing', () => {
  expect(order([['edge', 0, 0, 0, 100, 100, rotate('y', 90)], ['dot', 0, 0, 200, 0, 0], ['card', 0, 0, 400, 800, 800]])).toBe('card dot edge')
})
test('120 layers are put in order in under 5 ms', () => {
  const dust: Thing[] = Array.from({ length: 120 }, (_, i) => [`d${i}`, (i * 379) % 1900 - 950, (i * 211) % 1000 - 500, (i * 97) % 2000 - 1000, 8, 8])
  for (let i = 0; i < 20; i++) order(dust, view({ tiltX: 20 }))
  // The fastest run: the others also measure what else the computer does.
  const took = Array.from({ length: 10 }, () => { const began = performance.now(); order(dust, view({ tiltX: 20 })); return performance.now() - began })
  expect(Math.min(...took)).toBeLessThan(5)
})
test('a picture shows it: a small light over a tilted card', async () => {
  const e = await testEngine(), at = (tiltX: number) => renderFrame(e, '', scene([box('#ffffff', { is3D: true, width: 6, height: 6, transform: { y: 30, z: -2 } }), box('#ff0000', { is3D: true, width: 90, height: 90 })], { scene: { camera: { tiltX } } }), 0)
  for (const tilt of [-40, 0, 40]) {
    const f = at(tilt)
    expect(Array.from({ length: 100 }, (_, y) => pixel(f, 100, 50, y)[2]).some((v) => v > 200), String(tilt)).toBe(true)
  }
})
