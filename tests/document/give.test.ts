import { giving, refusal } from '../../src/app/ui/library/give.ts'
import { applyCommands } from '../../src/document/commands.ts'
import { type Layer, parseProject } from '../../src/document/schema.ts'
import { brokenUses } from '../../src/engine/broken.ts'
import { testEngine } from '../helpers/image.ts'

const e = await testEngine()
const p = parseProject({ version: 2, name: 'T', width: 1920, height: 1080, fps: 30, scenes: [{ id: 's', duration: 4, layers: [
  { type: 'group', id: 'g', name: 'Card' }, { type: 'shape', id: 'button', name: 'Button', parent: 'g', start: 1 }, { type: 'shape', id: 'deep', name: 'Deep', is3D: true }, { type: 'text', id: 'words', name: 'Words', text: 'Hi' }] }] })
const l = (id: string) => p.scenes[0]!.layers.find((x) => x.id === id) as Layer
const move = (id: string) => ({ kind: 'move' as const, id, name: id })
const give = (id: string, layers: Layer[]) => { const { commands, ids } = giving(p, layers, move(id), () => 0.5); return { q: applyCommands(p, commands), ids } }

test('a cursor given to a button is a pointer in front of everything that clicks it', () => {
  const { q, ids } = give('cursor', [l('button')]), all = q.scenes[0]!.layers, made = all.at(-1)!
  expect(ids).toEqual([made.id])
  expect(made).toMatchObject({ type: 'shape', name: 'Cursor', parent: null, start: 1, transform: { anchorX: 0, anchorY: 0 }, moves: [{ move: 'cursor', at: 0.5, params: { to: 'button' } }] })
  expect(all.find((x) => x.id === 'button')!.moves).toEqual([])
  expect(brokenUses(e, '', q)).toEqual([])
})
test('a zoom given to a layer goes to the camera of its scene, counted from the start of the scene', () => {
  const { q } = give('zoomTo', [l('deep')])
  expect(q.scenes[0]!.camera.moves).toMatchObject([{ move: 'zoomTo', at: 0.5, params: { to: 'deep' } }])
  expect(q.scenes[0]!.layers).toEqual(p.scenes[0]!.layers)
  expect(brokenUses(e, '', q)).toEqual([])
})
test('other moves go to the layers themselves', () => {
  const { q, ids } = give('press', [l('button'), l('deep')])
  expect(ids).toEqual(['button', 'deep'])
  expect(q.scenes[0]!.layers.map((x) => x.moves.length)).toEqual([0, 1, 1, 0])
})
test('what cannot work is refused with a reason', () => {
  expect(refusal(move('cardStack'), l('button'), p)).toMatch(/group/)
  expect(refusal(move('zoomTo'), l('button'), p)).toMatch(/3D/)
  expect(refusal(move('typing'), l('button'), p)).toMatch(/text/)
  expect([refusal(move('cardStack'), l('g'), p), refusal(move('zoomTo'), l('deep'), p), refusal(move('typing'), l('words'), p), refusal(move('cursor'), l('button'), p)]).toEqual([null, null, null, null])
})
