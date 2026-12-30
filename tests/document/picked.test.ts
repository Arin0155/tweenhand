import { applyCommands } from '../../src/document/commands.ts'
import { easePicked, movePicked, pasteKeys, removePicked, takeKeys } from '../../src/document/picked.ts'
import { parseProject } from '../../src/document/schema.ts'

const keys = (...k: [number, number][]) => ({ keys: k.map(([t, v]) => ({ t, v, ease: 'linear' })) })
const p = parseProject({ version: 2, name: 'T', width: 100, height: 100, fps: 30, scenes: [{ id: 's', duration: 4, layers: [
  { type: 'shape', id: 'a', name: 'a', start: 1, transform: { x: keys([0, 1], [0.5, 2], [1, 3]), y: keys([0.5, 7]) }, masks: [{ id: 'm', path: 'M0 0', x: keys([0, 1], [1, 2]), y: keys([0, 5], [1, 6]) }] },
  { type: 'text', id: 'b', name: 'b', text: 'b' },
] }] })
const layer = (q: typeof p, id: string) => q.scenes[0]!.layers.find((l) => l.id === id)!
const at = (path: string, t: number, l = 'a') => ({ layer: l, path, t })
const list = (a: unknown) => (a as { keys: { t: number; v: number }[] }).keys.map((k) => [k.t, k.v])

test('picked keyframes of several settings move, change and go away together', () => {
  const refs = [at('transform.x', 0.5), at('transform.y', 0.5), at('masks.m.x', 1), at('masks.m.y', 1)]
  const moved = layer(applyCommands(p, movePicked(p, refs, 0.2)), 'a')
  expect([list(moved.transform.x), list(moved.transform.y), list(moved.masks[0]!.x), list(moved.masks[0]!.y)]).toEqual([[[0, 1], [0.7, 2], [1, 3]], [[0.7, 7]], [[0, 1], [1.2, 2]], [[0, 5], [1.2, 6]]])
  const higher = layer(applyCommands(p, movePicked(p, refs.slice(0, 1), 0, (v) => v + 10)), 'a')
  expect(list(higher.transform.x)).toEqual([[0, 1], [0.5, 12], [1, 3]])
  const fewer = layer(applyCommands(p, removePicked(p, refs)), 'a')
  expect([list(fewer.transform.x), fewer.transform.y]).toEqual([[[0, 1], [1, 3]], 7])
  const eased = layer(applyCommands(p, easePicked(p, refs.slice(0, 1), 'hold')), 'a').transform.x as { keys: { ease: unknown }[] }
  expect(eased.keys.map((k) => k.ease)).toEqual(['linear', 'hold', 'linear'])
})
test('pasted keyframes keep their distances, and settings that a layer does not have are left out', () => {
  const taken = takeKeys(p, [at('transform.x', 0.5), at('transform.x', 1), at('masks.m.x', 1)]), made = pasteKeys(p, taken, ['b'], 2), now = layer(applyCommands(p, made.commands), 'b')
  expect(list(now.transform.x)).toEqual([[2, 2], [2.5, 3]])
  expect(made.refs).toEqual([at('transform.x', 2, 'b'), at('transform.x', 2.5, 'b')])
  expect(list(layer(applyCommands(p, pasteKeys(p, taken, ['a'], 2).commands), 'a').transform.x)).toEqual([[0, 1], [0.5, 2], [1, 2], [1.5, 3]])
})
