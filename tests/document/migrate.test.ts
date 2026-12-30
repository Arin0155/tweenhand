import { readFileSync } from 'node:fs'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { applyCommands } from '../../src/document/commands.ts'
import { migrate } from '../../src/document/migrate.ts'
import { newProject, parseProject, projectDuration, sceneStart } from '../../src/document/schema.ts'
import { Session } from '../../src/document/store.ts'
import { clashes, markYours } from '../../src/document/yours.ts'
import { frameSize, renderFrame } from '../../src/engine/render.ts'
import { matchReference, testEngine } from '../helpers/image.ts'

const CLIPS = ['clean', 'bold', 'playful'], old = (clip: string) => JSON.parse(readFileSync(join(import.meta.dirname, `../fixtures/v1/${clip}.json`), 'utf8'))
const small = { version: 1, name: 'T', width: 100, height: 100, fps: 30, scenes: [{ id: 's', duration: 2, layers: [{ type: 'group', id: 'a', name: 'a' }] }] }

test.each(CLIPS)('the version 1 clip %s opens as version 2 and looks the same', async (clip) => {
  const p = parseProject(migrate(old(clip))), e = await testEngine(), [w, h] = frameSize(p, 0.25)
  expect(p.version).toBe(2)
  expect(p.overlay).toMatchObject({ id: 'overlay', layers: [] })
  for (const t of [1, 5, 9]) matchReference(e, `v1-${clip}-${t}`, renderFrame(e, join(import.meta.dirname, '../../clips', clip), p, t, { scale: 0.25 }), w, h)
})
test('a version 2 project is left alone', () => {
  const p = newProject({ name: 'T', width: 100, height: 100, fps: 30 })
  expect(migrate(p)).toBe(p)
})
test('a file from a newer app is refused by name', () => expect(() => migrate({ version: 3 })).toThrow(/version 3/))
test('something in an older file that is called "overlay" gets another id, and what points at it follows', () => {
  const p = parseProject(migrate({ ...small, scenes: [{ id: 'overlay', duration: 2, layers: [{ type: 'group', id: 'overlay-2', name: '' }] }, { id: 's', duration: 1, layers: [
    { type: 'group', id: 'g', name: '' }] }] }))
  expect(p.scenes.map((s) => s.id)).toEqual(['overlay-3', 's'])
  const q = parseProject(migrate({ ...small, scenes: [{ id: 's', duration: 2, layers: [{ type: 'group', id: 'overlay', name: '' }, { type: 'group', id: 'b', name: '', parent: 'overlay' }, { type: 'text', id: 'c', name: '', text: 'x', matte: { layer: 'overlay' } }] }] }))
  expect(q.scenes[0]!.layers.map((l) => [l.id, l.parent, l.matte?.layer])).toEqual([['overlay-2', null, undefined], ['b', 'overlay-2', undefined], ['c', null, 'overlay-2']])
})

test('looking changes nothing; the first edit keeps a copy of the old file; undo goes back past it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'charm-')), file = join(dir, 'project.json'), before = JSON.stringify(small), copy = join(dir, 'history/before-version-2.json')
  await writeFile(file, before)
  const s = await Session.open(dir), rename = (name: string) => s.edit([{ op: 'setProject', set: { name } }], { author: 'user', label: 'Name', revision: s.revision })
  expect(await readFile(file, 'utf8')).toBe(before)
  await expect(readFile(copy, 'utf8')).rejects.toThrow()
  await rename('One')
  expect(await readFile(copy, 'utf8')).toBe(before)
  await rename('Two')
  expect(await readFile(copy, 'utf8')).toBe(before)
  const again = await Session.open(dir)
  await again.goTo(0)
  expect(again.project.name).toBe('T')
  await s.undo()
  expect(s.project.name).toBe('Two')
})

// ---------- the layers across all scenes
const p = applyCommands(newProject({ name: 'T', width: 100, height: 100, fps: 30 }), [
  { op: 'addScene', scene: { id: 's', duration: 2 } }, { op: 'addScene', scene: { id: 's2', duration: 3 } },
  { op: 'addLayer', scene: 'overlay', layer: { type: 'group', id: 'logo', name: 'Logo' } }, { op: 'addLayer', scene: 'overlay', layer: { type: 'group', id: 'late', name: 'Late', start: 4 } },
])
test('the overlay starts at 0 and lasts as long as the project', () => {
  expect(sceneStart(p, 'overlay')).toBe(0)
  expect(p.overlay.duration).toBe(projectDuration(p))
  expect(p.overlay.duration).toBe(5)
})
test('overlay layers that reach the end follow it when a scene gets longer, shorter or goes away', () => {
  const q = applyCommands(p, [{ op: 'setScene', scene: 's', set: { duration: 5 } }])
  expect(q.overlay.layers.map((l) => l.end)).toEqual([8, 8])
  // One that would begin after the end is simply not seen, and never stops you from cutting the video.
  const short = applyCommands(p, [{ op: 'removeScene', scene: 's2' }])
  expect(short.overlay.layers.map((l) => [l.start, l.end])).toEqual([[0, 2], [4, 5]])
})
test('what belongs to the video as a whole cannot be set on the overlay', () => {
  for (const c of [{ op: 'removeScene', scene: 'overlay' }, { op: 'moveScene', scene: 'overlay', index: 0 }, { op: 'setScene', scene: 'overlay', set: { duration: 3 } }, { op: 'setScene', scene: 'overlay', set: { background: null } }] as const)
    expect(() => applyCommands(p, [c])).toThrow('the layers across all scenes always last as long as the video')
  expect(() => applyCommands(p, [{ op: 'addScene', scene: { id: 'overlay', duration: 1 } }])).toThrow(/duplicate/)
})
test('making a scene longer does not make the overlay yours', () => {
  const q = markYours(p, applyCommands(p, [{ op: 'setScene', scene: 's', set: { duration: 5 } }]))
  expect(q.overlay.yours).toEqual([])
  expect(q.overlay.layers[0]!.yours).toEqual([])
  const moved = markYours(p, applyCommands(p, [{ op: 'setLayer', layer: 'logo', set: { transform: { x: 9 } } }]))
  expect(moved.overlay.layers[0]!.yours).toEqual(['transform.x'])
  expect(clashes(moved, applyCommands(moved, [{ op: 'setLayer', layer: 'logo', set: { transform: { x: 1 } } }])).map((c) => c.path)).toEqual(['transform.x'])
})
