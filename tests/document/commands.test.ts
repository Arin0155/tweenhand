import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { applyCommands, type Command, CommandError } from '../../src/document/commands.ts'
import { allLayers, newProject, type Project } from '../../src/document/schema.ts'
import { openProject, saveProject, Session } from '../../src/document/store.ts'

const text = (id: string, more: object = {}) => ({ type: 'text', id, name: id, text: 'Hi', ...more })
const start = applyCommands(newProject({ name: 'T', width: 100, height: 100, fps: 30 }), [
  { op: 'addScene', scene: { id: 's', duration: 2 } },
  { op: 'addLayer', scene: 's', layer: text('a', { transform: { x: 1, y: 2 } }) },
])
const layer = (p: Project, id: string) => p.scenes[0]!.layers.find((l) => l.id === id)!
const claude = { by: 'claude' as const }
const session = async () => {
  const dir = await mkdtemp(join(tmpdir(), 'charm-'))
  await saveProject(dir, start)
  return Session.open(dir)
}
const move = (x: number): Command => ({ op: 'setLayer', layer: 'a', set: { transform: { x } } })

test('one bad command in a group changes nothing', () => {
  const before = structuredClone(start)
  try {
    applyCommands(start, [move(5), move(6), { op: 'setLayer', layer: 'nope', set: {} }])
    expect.unreachable()
  } catch (e) {
    expect(e).toBeInstanceOf(CommandError)
    expect((e as CommandError).index).toBe(2)
  }
  expect(start).toEqual(before)
})
test('setLayer merges transform.x without resetting transform.y', () => {
  const l = layer(applyCommands(start, [move(9)]), 'a')
  expect(l.transform).toMatchObject({ x: 9, y: 2 })
})
test('setLayer replaces a keys array instead of merging it', () => {
  const keys = (...t: number[]) => ({ keys: t.map((x) => ({ t: x, v: x, ease: 'linear' })) })
  const set = (x: unknown): Command => ({ op: 'setLayer', layer: 'a', set: { transform: { x } } })
  expect(layer(applyCommands(start, [set(keys(0, 1, 2)), set(keys(5))]), 'a').transform.x).toEqual(keys(5))
  expect(layer(applyCommands(start, [set(keys(0, 1)), set(7)]), 'a').transform.x).toBe(7)
})
test('changing the fill kind replaces the whole fill', () => {
  const g = { kind: 'linear', stops: [{ at: 0, color: '#000000' }, { at: 1, color: '#ffffff' }] }
  const p = applyCommands(start, [{ op: 'setLayer', layer: 'a', set: { fill: g } }])
  expect(layer(p, 'a')).toMatchObject({ fill: { kind: 'linear' } })
})
test('changing type or id is refused', () => {
  expect(() => applyCommands(start, [{ op: 'setLayer', layer: 'a', set: { id: 'b' } }])).toThrow(/id/)
})
test('removing a parent removes its children', () => {
  const p = applyCommands(start, [
    { op: 'addLayer', scene: 's', layer: text('b', { parent: 'a' }) },
    { op: 'addLayer', scene: 's', layer: text('c', { parent: 'b' }) },
    { op: 'removeLayer', layer: 'a' },
  ])
  expect(p.scenes[0]!.layers).toEqual([])
})
test('removing a layer used as a matte is refused and names the user of it', () => {
  const p = applyCommands(start, [{ op: 'addLayer', scene: 's', layer: text('b', { matte: { layer: 'a' } }) }])
  expect(() => applyCommands(p, [{ op: 'removeLayer', layer: 'a' }])).toThrow('"b"')
})
test('changing scene length carries along layers that ran to its end', () => {
  const p = applyCommands(start, [{ op: 'setScene', scene: 's', set: { duration: 5 } }])
  expect(layer(p, 'a').end).toBe(5)
})
test('author claude cannot change or remove a locked layer', () => {
  const p = applyCommands(start, [{ op: 'setLayer', layer: 'a', set: { locked: true } }])
  expect(() => applyCommands(p, [move(1)], claude)).toThrow(/locked/)
  expect(() => applyCommands(p, [{ op: 'moveLayer', layer: 'a', index: 0 }], claude)).toThrow(/locked/)
  expect(() => applyCommands(p, [{ op: 'removeLayer', layer: 'a' }], claude)).toThrow(/locked/)
  expect(() => applyCommands(p, [{ op: 'removeScene', scene: 's' }], claude)).toThrow(/locked/)
  expect(() => applyCommands(p, [move(1)], { by: 'user' })).not.toThrow()
})
test('author claude cannot unlock a layer', () => {
  const p = applyCommands(start, [{ op: 'setLayer', layer: 'a', set: { locked: true } }])
  expect(() => applyCommands(p, [{ op: 'setLayer', layer: 'a', set: { locked: false } }], claude)).toThrow(/locked/)
})
test('claude cannot remove an unlocked parent that holds a locked child', () => {
  const p = applyCommands(start, [{ op: 'addLayer', scene: 's', layer: text('b', { parent: 'a', locked: true }) }])
  expect(() => applyCommands(p, [{ op: 'removeLayer', layer: 'a' }], claude)).toThrow(/locked/)
})
test('an edit with an old revision is refused', async () => {
  const s = await session(), old = s.revision
  await s.edit([move(3)], { author: 'user', label: 'a', revision: old })
  await expect(s.edit([move(4)], { author: 'claude', label: 'b', revision: old })).rejects.toThrow(String(s.revision))
  expect(layer(s.project, 'a').transform.x).toBe(3)
})
test('an edit made by another process is noticed', async () => {
  const s = await session(), other = await Session.open(s.dir)
  await other.edit([move(8)], { author: 'user', label: 'x', revision: other.revision })
  await expect(s.edit([move(4)], { author: 'claude', label: 'b', revision: s.revision })).rejects.toThrow(/changed/)
  expect(layer(s.project, 'a').transform.x).toBe(8)
})
test('two edits sent at once do not both use one revision', async () => {
  const s = await session(), r = s.revision
  const done = await Promise.allSettled([1, 2].map((x) => s.edit([move(x)], { author: 'claude', label: 'b', revision: r })))
  expect(done.map((d) => d.status).sort()).toEqual(['fulfilled', 'rejected'])
})
test('a group of commands undoes as one step, and redo restores it', async () => {
  const s = await session()
  await s.edit([move(3), move(4)], { author: 'claude', label: 'a', revision: s.revision })
  await s.undo()
  expect(s.project).toEqual(start)
  await s.redo()
  expect(layer(s.project, 'a').transform.x).toBe(4)
  expect((await Session.open(s.dir)).project).toEqual(s.project)
})
test('moveScene puts a scene in another place', () => {
  const p = applyCommands(start, [{ op: 'addScene', scene: { id: 'z', duration: 1 } }])
  expect(applyCommands(p, [{ op: 'moveScene', scene: 'z', index: 0 }]).scenes.map((s) => s.id)).toEqual(['z', 's'])
  expect(() => applyCommands(p, [{ op: 'moveScene', scene: 'q', index: 0 }])).toThrow(/no scene "q"/)
})

test('a change inside a list goes by id and leaves the rest of the list alone', () => {
  const list = applyCommands(start, [{ op: 'setLayer', layer: 'a', set: { moves: [{ id: 'in', move: 'typewriter', at: 0.2 }, { id: 'keys', move: 'wave' }] } }]), moves = (set: object) => (layer(applyCommands(list, [{ op: 'setLayer', layer: 'a', set: { moves: set } }]), 'a').moves)
  expect(moves({ in: { at: 0.5 }, keys: { duration: 2 } })).toMatchObject([{ id: 'in', move: 'typewriter', at: 0.5 }, { id: 'keys', move: 'wave', duration: 2 }])
  expect(moves({ new: { id: 'new', move: 'wave' } }).map((m) => m.id)).toEqual(['in', 'keys', 'new'])
  expect(moves([{ id: 'only', move: 'wave' }]).map((m) => m.id)).toEqual(['only'])
  expect(() => moves({ gone: { at: 1 } })).toThrow(/there is no "gone" in this list/)
})
test('a scene that would end before one of its layers begins says which', () => {
  const late = applyCommands(start, [{ op: 'addLayer', scene: 's', layer: text('b', { name: 'Late', start: 1.36 }) }])
  expect(() => applyCommands(late, [{ op: 'setScene', scene: 's', set: { duration: 1 } }])).toThrow('“Late” begins at 1.36 s, so this scene cannot end before that')
})

const bold = openProject(join(import.meta.dirname, '../../clips/bold'))
test('moving every layer of a film at once is quick enough to follow the hand', async () => {
  const p = (await bold), layers = allLayers(p), cmds: Command[] = Array.from({ length: 117 }, (_, i) => ({ op: 'setLayer', layer: layers[i % layers.length]!.id, set: { transform: { y: i } } }))
  const took = Array.from({ length: 20 }, () => { const began = performance.now(); applyCommands(p, cmds); return performance.now() - began }).sort((a, b) => a - b)
  expect(took[10]).toBeLessThan(12)
})
test('a list that fails still says which command it was, and gives the same as one by one', () => {
  const p = applyCommands(start, [{ op: 'addLayer', scene: 's', layer: text('b') }]), set = (layer: string, set: object): Command => ({ op: 'setLayer', layer, set })
  expect(() => applyCommands(p, [set('a', { size: 20 }), set('b', { size: -1 })])).toThrow(/command 1/)
  expect(() => applyCommands(p, [set('a', { size: 20 }), set('nope', {}), set('b', { size: -1 })])).toThrow(/command 1/)
  const all = [set('a', { moves: [{ id: 'm', move: 'wave' }] }), set('b', { size: 30 }), set('a', { moves: { m: { at: 1 } } })]
  expect(applyCommands(p, all)).toEqual(all.reduce((q, c) => applyCommands(q, [c]), p))
})
test('one setting of a body leaves the others as they are, also its spring', () => {
  const p = applyCommands(start, [{ op: 'setLayer', layer: 'a', set: { body: { type: 'loose', shape: 'circle', bounce: 0.9 } } }, { op: 'setLayer', layer: 'a', set: { body: { spring: 200 } } }])
  expect(layer(p, 'a').body).toMatchObject({ shape: 'circle', bounce: 0.9, spring: 200 })
})
