import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { prepare } from '../../src/document/recordings.ts'
import { split, trim } from '../../src/document/arrange.ts'
import { applyCommands } from '../../src/document/commands.ts'
import type { Project } from '../../src/document/schema.ts'
import { brokenUses } from '../../src/engine/broken.ts'
import { renderFrame } from '../../src/engine/render.ts'
import { exportVideo } from '../../src/export/export.ts'
import { saveProject } from '../../src/document/store.ts'
import { film, numberOf, ownCache, turned } from '../helpers/film.ts'
import { pixel, scene, testEngine } from '../helpers/image.ts'

const e = await testEngine(), dir = mkdtempSync(join(tmpdir(), 'charm-rec-')), cache = ownCache()
film(join(dir, 'a.mp4'))
const rec = (more: object = {}, o: { duration?: number } = {}) => scene([{ type: 'recording', asset: 'a.mp4', width: 160, height: 90, ...more }], { width: 160, height: 90, duration: o.duration ?? 12, fps: 30 })
const at = (p: Project, t: number, scale = 1) => pixel(renderFrame(e, dir, p, t, { scale }), 160 * scale, 80 * scale, 45 * scale)
beforeAll(() => prepare(join(dir, 'a.mp4'), { fps: 30 }))

test('the right frame shows: trimmed by 1 s and at double speed, 0.5 s in', () => {
  expect(numberOf(at(rec({ from: 1, speed: 2 }), 0.5)[0])).toBe(60)
  expect([0, 1, 29, 60].map((n) => numberOf(at(rec(), n / 30)[0]))).toEqual([0, 1, 29, 60])
})
test('large and small pictures show the same frame', () => {
  expect(numberOf(at(rec({ width: 320, height: 180 }), 1)[0])).toBe(30)
  expect(numberOf(at(rec(), 1, 0.25)[0])).toBe(30)
})
test('after its end the last frame stays', () => expect(numberOf(at(rec(), 10)[0])).toBe(89))
test('motion blur never mixes two frames of a recording', () => {
  expect(numberOf(pixel(renderFrame(e, dir, rec({ speed: 20 }), 0.1, { blurSamples: 8 }), 160, 80, 45)[0])).toBe(60)
})
test('phone and variable-rate recordings keep their time and stand upright', async () => {
  film(join(dir, 'uneven.mp4'), { filter: ",select='not(eq(mod(n,3),1))'" })
  turned(join(dir, 'a.mp4'), join(dir, 'turned.mp4'))
  for (const f of ['uneven.mp4', 'turned.mp4']) await prepare(join(dir, f), { fps: 30 })
  expect([0, 10, 30, 80].map((n) => numberOf(at(rec({ asset: 'uneven.mp4' }), n / 30)[0]))).toEqual([0, 9, 30, 80])
  expect(numberOf(at(rec({ asset: 'turned.mp4', width: 45, height: 80 }), 1)[0])).toBe(30)
})
test('round corners', () => {
  const px = renderFrame(e, dir, rec({ radius: 30 }), 2)
  expect([pixel(px, 160, 1, 1)[0], pixel(px, 160, 30, 2)[0]]).toEqual([0, expect.any(Number)])
  expect(pixel(px, 160, 31, 2)[0]).toBeGreaterThan(100)
})
test('a missing file shows the placeholder and a warning', () => {
  const p = rec({ asset: 'gone.mp4' })
  expect(brokenUses(e, dir, p)).toEqual([expect.objectContaining({ layer: 'l0', problem: expect.stringMatching(/no recording at "gone.mp4"/) })])
  const px = renderFrame(e, dir, p, 0), seen = new Set(Array.from({ length: 16 }, (_, i) => pixel(px, 160, 5 + i * 10, 5).join()))
  expect(seen.has('255,0,255')).toBe(true)
})
test('a replaced file never shows an old picture', async () => {
  cpSync(join(dir, 'a.mp4'), join(dir, 'b.mp4'))
  await prepare(join(dir, 'b.mp4'), { fps: 30 })
  const p = rec({ asset: 'b.mp4' }), waiting = [58, 58, 64]
  expect(numberOf(at(p, 0)[0])).toBe(0)
  film(join(dir, 'b.mp4'), { from: 116 })
  expect(at(p, 0)).toEqual(waiting)
  await prepare(join(dir, 'b.mp4'), { fps: 30 })
  expect(numberOf(at(p, 0)[0], 116)).toBe(0)
})
test('cutting and trimming keep every frame in its place', () => {
  const p = rec({ speed: 0.5 }), cut = applyCommands(p, split(p, ['l0'], 2).commands), late = applyCommands(p, trim(p, 'l0', 'start', 1))
  for (const q of [cut, late]) expect(numberOf(at(q, 3)[0])).toBe(45)
})
test('export waits until the pictures are ready', async () => {
  rmSync(cache, { recursive: true, force: true })
  await saveProject(dir, rec({}, { duration: 0.2 }))
  const out = join(dir, 'out.mp4'), told: number[] = []
  await exportVideo(dir, out, { workers: 1, blurSamples: 1, onPreparing: (x) => told.push(x) })
  expect(told.at(-1)).toBe(1)
  await prepare(out, { fps: 30 })
  // Compressed twice, so a grey may be one step off. The grey of a recording that is not ready would be 17.
  for (const n of [0, 3, 5]) expect(Math.abs(numberOf(at(rec({ asset: 'out.mp4' }), n / 30)[0]) - n)).toBeLessThanOrEqual(1)
})
