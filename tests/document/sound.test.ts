import { applyCommands } from '../../src/document/commands.ts'
import { newProject, type Project } from '../../src/document/schema.ts'
import { heard, levelAt } from '../../src/document/sound.ts'

const p = applyCommands(newProject({ name: 'S', width: 640, height: 360, fps: 30 }), [{ op: 'addScene', scene: { id: 's', duration: 4 } }])
const set = (q: Project, audio: object) => applyCommands(q, [{ op: 'setProject', set: { audio } }])
const LENGTH: Record<string, number> = { 'a.wav': 10, 'b.wav': 1 }, lengthOf = (a: string) => LENGTH[a] ?? null

test('everything is cut to the video and to its file, and what cannot be heard is left out', () => {
  const q = set(p, { music: { id: 'm', asset: 'a.wav', from: 2, fadeOut: 1 }, sounds: [{ id: 'x', asset: 'b.wav', at: 3.5 }, { id: 'y', asset: 'b.wav', at: 1, from: 0.25 }, { id: 'late', asset: 'b.wav', at: 4 }, { id: 'gone', asset: 'c.wav' }, { id: 'over', asset: 'b.wav', from: 1 }] })
  expect(heard(q, lengthOf).map((h) => [h.id, h.at, h.from, h.seconds])).toEqual([['m', 0, 2, 4], ['x', 3.5, 0, 0.5], ['y', 1, 0.25, 0.75]])
})
test('fades and volume', () => {
  const h = heard(set(p, { music: { id: 'm', asset: 'a.wav', volume: 0.5, fadeIn: 1, fadeOut: 2 } }), lengthOf)[0]!
  expect([0, 0.5, 1, 2, 3, 4].map((t) => levelAt(h, t))).toEqual([0, 0.25, 0.5, 0.5, 0.25, 0])
  // Together the fades are never longer than the sound.
  expect(heard(set(p, { sounds: [{ id: 'x', asset: 'b.wav', fadeIn: 0.8, fadeOut: 0.8 }] }), lengthOf)[0]).toMatchObject({ fadeIn: 0.8, fadeOut: expect.closeTo(0.2) })
})
test('sounds and markers change one by one', () => {
  let q = set(p, { sounds: [{ id: 'x', asset: 'b.wav' }, { id: 'y', asset: 'b.wav' }] })
  q = applyCommands(q, [{ op: 'setProject', set: { audio: { sounds: { y: { volume: 0.5 }, z: { id: 'z', asset: 'a.wav' } } }, markers: [{ id: 'k', t: 1 }] } }, { op: 'setProject', set: { markers: { k: { name: 'Drop' } } } }])
  expect(q.audio.sounds.map((s) => [s.id, s.volume])).toEqual([['x', 1], ['y', 0.5], ['z', 1]])
  expect(q.markers).toEqual([{ id: 'k', t: 1, name: 'Drop', yours: [] }])
  expect(() => set(q, { sounds: { x: { volume: 9 } } })).toThrow()
})
