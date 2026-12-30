import { split, trim } from '../../src/document/arrange.ts'
import { applyCommands } from '../../src/document/commands.ts'
import type { ParticleLayer, Project } from '../../src/document/schema.ts'
import { readyParticles } from '../../src/catalog/particles.ts'
import { brokenUses } from '../../src/engine/broken.ts'
import { specks } from '../../src/engine/particles.ts'
import { renderFrame } from '../../src/engine/render.ts'
import { matchReference, maxDiff, meanDiff, scene, testEngine } from '../helpers/image.ts'

const e = await testEngine(), W = 480, H = 300
const film = (more: object, o: object = {}) => scene([{ type: 'particles', id: 'p', ...more }], { width: W, height: H, duration: 6, ...o })
const one = (p: Project) => p.scenes[0]!.layers[0] as ParticleLayer
const stream = (more: object = {}) => one(film({ amount: 100, life: 2, lifeSpread: 0, warm: false, ...more }))
const flat = { gravity: 0, drag: 0, drift: 0, speed: 200, speedSpread: 0 }

test('a speck moves evenly from frame to frame', () => {
  const l = stream(flat), at = (t: number) => specks(l, t, 1)
  for (let t = 1; t < 1.5; t += 1 / 60) {
    const a = at(t), b = at(t + 1 / 60)
    // Nothing is older than two seconds yet, so the numbers stay the same.
    a.forEach((s, i) => expect(Math.hypot(b[i]!.x - s.x, b[i]!.y - s.y)).toBeLessThan((200 / 60) * 1.5))
  }
})
test('at any time the number is right', () => {
  expect(specks(stream(), 5, 1)).toHaveLength(200)
  expect(specks(stream(), 0.5, 1)).toHaveLength(50)
  expect(specks(stream({ mode: 'burst', amount: 300 }), 0, 1)).toHaveLength(300)
  expect(specks(stream({ mode: 'burst', amount: 300 }), 2.01, 1)).toHaveLength(0)
})
test('a warm stream is full from its first frame', () => {
  expect(specks(stream({ warm: true }), 0, 1)).toHaveLength(200)
  expect(specks(stream(), 0, 1)).toHaveLength(0)
})
test('the same seed gives the same specks; another gives others', () => {
  expect(specks(stream(), 3, 1)).toEqual(specks(stream(), 3, 1))
  expect(specks(stream(), 3, 1)).not.toEqual(specks(stream(), 3, 2))
  expect(specks(stream(), 3, 1)).not.toEqual(specks({ ...stream(), id: 'other' }, 3, 1))
})
test('gravity pulls down, drag brings to rest, and the start area is kept', () => {
  const mean = (more: object, t: number) => { const all = specks(stream({ mode: 'burst', amount: 400, life: 10, width: 100, height: 100, ...flat, ...more }), t, 1); return all.reduce((s, x) => s + x.y, 0) / all.length }
  expect(mean({ speed: 0, gravity: 1000 }, 1) - mean({ speed: 0 }, 1)).toBeCloseTo(500, 3)
  // With drag, a speck comes no further than speed / drag.
  expect(mean({ angle: 90, spread: 0, drag: 2 }, 9) - mean({ speed: 0 }, 9)).toBeCloseTo(100, 1)
  for (const s of specks(stream({ mode: 'burst', width: 100, height: 40, speed: 0, gravity: 0, drift: 0 }), 0, 1)) expect(s.x >= 0 && s.x <= 100 && s.y >= 0 && s.y <= 40).toBe(true)
})
test('cutting it in two or trimming its start leaves the stream as it was', () => {
  const p = film({ amount: 60, life: 2 }), two = applyCommands(p, split(p, ['p'], 2).commands), short = applyCommands(p, trim(p, 'p', 'start', 1))
  for (const t of [1.5, 2.5, 4]) expect(maxDiff(renderFrame(e, '', p, t), renderFrame(e, '', two, t))).toBe(0), expect(maxDiff(renderFrame(e, '', p, t), renderFrame(e, '', short, t))).toBe(0)
})
test.each(readyParticles.map((x) => [x.id, x.layer] as const))('%s matches its reference images', (id, layer) => {
  const p = film(layer(W, H), { scene: { background: { kind: 'solid', color: '#16202e' } } })
  for (const t of [0.4, 1.6]) matchReference(e, `particles-${id}-${t * 10}`, renderFrame(e, '', p, t), W, H)
})
test.each(['dot', 'ring', 'square', 'streak', 'confetti'])('%s takes its colours, and its opacity', (shape) => {
  const at = (more: object) => renderFrame(e, '', film({ shape, mode: 'burst', amount: 1, size: 80, sizeSpread: 0, sizeEnd: 80, width: 0, height: 0, life: 4, lifeSpread: 0, opacityIn: 0, opacityOut: 0, ...flat, speed: 1, colors: ['#ff0000'], ...more }), 0.5)
  const sum = (f: Uint8Array) => { let r = 0, g = 0; for (let i = 0; i < f.length; i += 4) (r += f[i]!), (g += f[i + 1]!); return [r, g] as const }
  expect(sum(at({}))[0]).toBeGreaterThan(2e4), expect(sum(at({}))[1]).toBeLessThan(sum(at({}))[0] / 4)
  const half = sum(at({ opacityIn: 0.25 }))[0] / sum(at({}))[0]
  expect(half).toBeGreaterThan(0.45), expect(half).toBeLessThan(0.55)
})
test('particles get motion blur, and take effects and the camera like any layer', () => {
  const p = film({ ...flat, amount: 200, speed: 900, width: 10, height: 10 })
  expect(meanDiff(renderFrame(e, '', p, 1, { blurSamples: 6 }), renderFrame(e, '', p, 1))).toBeGreaterThan(0.3)
  for (const more of [{ effects: [{ id: 'x', effect: 'glow' }] }, { is3D: true, transform: { rotateY: 60 } }]) expect(meanDiff(renderFrame(e, '', film({ ...flat, ...more }), 1), renderFrame(e, '', film(flat), 1))).toBeGreaterThan(0.1)
})
test('a picture can be the speck, and one that is missing is reported', () => {
  const said = brokenUses(e, '', film({ shape: 'image', asset: 'assets/none.png' }))
  expect(said.map((x) => x.rule)).toEqual(['asset'])
  expect(brokenUses(e, '', film({ shape: 'image' })).map((x) => x.rule)).toEqual(['asset'])
  expect(() => renderFrame(e, '', film({ shape: 'image' }), 1)).not.toThrow()
})
