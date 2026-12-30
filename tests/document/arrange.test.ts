import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { copy, copyScene, group, into, layerRefs, paste, remove, shortestScene, slide, split, stagger, take, trim, ungroup } from '../../src/document/arrange.ts'
import { applyCommands, type Command } from '../../src/document/commands.ts'
import { type Layer, parseProject, type Project } from '../../src/document/schema.ts'
import { brokenUses } from '../../src/engine/broken.ts'
import { renderFrame } from '../../src/engine/render.ts'
import { box, maxDiff, scene, testEngine } from '../helpers/image.ts'

const e = await testEngine()
/** A folder with an effect that brightens the picture from the start of its layer to the end. */
const dir = mkdtempSync(join(tmpdir(), 'tweenhand-arrange-'))
mkdirSync(join(dir, 'effects'))
writeFileSync(join(dir, 'effects', 'rise.json'), JSON.stringify({ name: 'Rise' }))
writeFileSync(join(dir, 'effects', 'rise.sksl'), 'uniform shader image; uniform float progress; uniform float time; half4 main(float2 p) { half4 c = image.eval(p); return half4(c.rgb * half(progress) * half(0.7 + 0.3 * sin(time * 9.0)), c.a); }')
/** The largest difference in any pixel, at each of these times. */
const changed = (a: Project, b: Project, times: number[]) => times.map((t) => maxDiff(renderFrame(e, dir, a, t), renderFrame(e, dir, b, t)))
const times = (p: Project, ...ids: string[]) => ids.map((id) => { const l = by(p, id); return [l.start, l.end] })

const make = (layers: object[]) => parseProject({ version: 2, name: 'T', width: 640, height: 360, fps: 30, scenes: [{ id: 's', duration: 4, layers }] })
const shape = (id: string, more: object = {}) => ({ type: 'shape', id, name: id, ...more })
const by = (p: ReturnType<typeof make>, id: string) => p.scenes[0]!.layers.find((l) => l.id === id) as Layer

describe('copy', () => {
  const p = make([shape('under'), shape('child', { parent: 'g' }), { type: 'group', id: 'g', name: 'g', yours: ['transform.x'], locked: true }, shape('m', { parent: 'g' }), shape('user', { parent: 'g', matte: { layer: 'm' } }), shape('over', { parent: 'under' })])
  test('takes the contents along, and parents and mattes point to the copies', () => {
    const { commands, ids } = copy(p, ['g']), now = applyCommands(p, commands), group = ids[0]!
    const inside = now.scenes[0]!.layers.filter((l) => l.parent === group)
    expect(inside.map((l) => l.name)).toEqual(['child', 'm', 'user'])
    expect(inside.find((l) => l.name === 'user')!.matte!.layer).toBe(inside.find((l) => l.name === 'm')!.id)
    expect([by(now, group).locked, by(now, group).yours]).toEqual([false, []])
    expect(now.scenes[0]!.layers.slice(0, 5)).toEqual(p.scenes[0]!.layers.slice(0, 5))
  })
  test('puts the copies right above the originals, in the same order', () => {
    const { commands } = copy(p, ['g'])
    expect(applyCommands(p, commands).scenes[0]!.layers.map((l) => l.name)).toEqual(['under', 'child', 'g', 'm', 'user', 'child', 'g', 'm', 'user', 'over'])
  })
  test('a copy keeps a parent and a matte that are not copied themselves', () => {
    const { commands, ids } = copy(p, ['user', 'over']), now = applyCommands(p, commands)
    expect([by(now, ids[0]!).parent, by(now, ids[0]!).matte!.layer, by(now, ids[1]!).parent]).toEqual(['g', 'm', 'under'])
  })
})

describe('slide', () => {
  const p = make([shape('a', { start: 1, end: 2 }), shape('full', { start: 1 }), { type: 'group', id: 'g', name: 'g', start: 0.5, end: 2 }, shape('in', { parent: 'g', start: 1, end: 1.5 })])
  const slid = (ids: string[], dt: number) => applyCommands(p, slide(p, ids, dt))
  test('moves the layer and what is in it, and stops at the ends of the scene', () => {
    expect(times(slid(['g'], 0.5), 'g', 'in', 'a')).toEqual([[1, 2.5], [1.5, 2], [1, 2]])
    expect(times(slid(['g'], -3), 'g', 'in')).toEqual([[0, 1.5], [0.5, 1]])
    expect(times(slid(['a'], 9), 'a')).toEqual([[3, 4]])
  })
  test('a layer that already runs to the end of the scene starts later instead', () => {
    expect(times(slid(['full'], 1), 'full')).toEqual([[2, 4]])
    expect(times(slid(['full'], 9), 'full')[0]![0]).toBeCloseTo(4 - 1 / 30)
    expect(times(slid(['full'], -0.5), 'full')).toEqual([[0.5, 3.5]])
  })
})

test('a group can go earlier when its contents begin with the scene, and their animation goes along', () => {
  const p = scene([{ type: 'group', start: 0.8, end: 1.8 }, box('#00ff00', { parent: 'l0', transform: { x: keys([0.8, -30], [1.8, 30]) } }), box('#ff0000', { parent: 'l0', start: 0.9, end: 1.2, transform: { y: 30 } })])
  const now = applyCommands(p, slide(p, ['l0'], -0.5))
  expect(times(now, 'l0', 'l1', 'l2')).toEqual([[0.3, 1.3], [0, 2], [0.4, 0.7]])
  for (const t of [0.8, 1, 1.5]) expect(maxDiff(renderFrame(e, dir, p, t), renderFrame(e, dir, now, t - 0.5))).toBe(0)
})
const keys = (...k: [number, number][]) => ({ keys: k.map(([t, v]) => ({ t, v, ease: 'linear' })) })
const busy = () => scene([
  box('#ff2200', { transform: { x: keys([0, -30], [1.5, 30]), y: 20 }, effects: [{ id: 'fx', effect: 'rise' }, { id: 'b', effect: 'blur', params: { radius: keys([0, 0], [1.6, 6]) } }], start: 0.2 }),
  { type: 'text', text: 'go on', font: 'Arimo', size: 30, start: 0.2, moves: [{ id: 'in', move: 'explode', at: 0.1, duration: 1.2, params: { order: 'random' } }] },
])
test('trimming and moving in time change nothing that someone else changed meanwhile', () => {
  const p = busy(), theirs: Command[] = [{ op: 'setLayer', layer: 'l1', set: { size: 44, moves: { in: { params: { order: 'forward' } }, more: { id: 'more', move: 'wave' } } } }]
  const now = applyCommands(applyCommands(p, theirs), trim(p, 'l1', 'start', 0.6)), l = by(now, 'l1')
  expect(l).toMatchObject({ start: 0.6, size: 44, moves: [{ id: 'in', at: -0.3, params: { order: 'forward' } }, { id: 'more' }] })
})
test('the shortest a scene can be leaves a frame for the last layer that runs to its end', () => {
  const p = make([shape('a'), shape('late', { start: 1.36 }), shape('short', { start: 2, end: 2.5 })]), length = shortestScene(p.scenes[0]!, 30)
  expect(length).toBeCloseTo(41 / 30)
  expect(applyCommands(p, [{ op: 'setScene', scene: 's', set: { duration: length } }]).scenes[0]!.duration).toBe(length)
  expect(shortestScene(make([shape('a')]).scenes[0]!, 30)).toBeCloseTo(1 / 30)
})
describe('trim', () => {
  test('keyframes, moves and effects keep their place in time', () => {
    const p = busy(), later = applyCommands(p, [...trim(p, 'l0', 'start', 0.6), ...trim(p, 'l1', 'start', 0.6)])
    expect(times(later, 'l0', 'l1')).toEqual([[0.6, 2], [0.6, 2]])
    expect(changed(p, later, [0.6, 0.9, 1.5])).toEqual([0, 0, 0])
    const shorter = applyCommands(p, [...trim(p, 'l0', 'end', 1), ...trim(p, 'l1', 'end', 1)])
    expect(changed(p, shorter, [0.3, 0.6, 0.9])).toEqual([0, 0, 0])
    expect(changed(p, shorter, [1.1])[0]).toBeGreaterThan(50)
  })
  test('a layer keeps at least one frame, and stays inside the scene', () => {
    const p = busy()
    expect(times(applyCommands(p, trim(p, 'l0', 'start', 5)), 'l0')[0]![0]).toBeCloseTo(2 - 1 / 30)
    expect(times(applyCommands(p, trim(p, 'l0', 'end', -1)), 'l0')[0]![1]).toBeCloseTo(0.2 + 1 / 30)
    expect(times(applyCommands(p, trim(p, 'l0', 'end', 9)), 'l0')).toEqual([[0.2, 2]])
  })
})

describe('split', () => {
  test('the frames on both sides of the cut stay the same', () => {
    const p = busy(), { commands, ids } = split(p, ['l0', 'l1'], 0.7), cut = applyCommands(p, commands)
    expect(cut.scenes[0]!.layers.map((l) => l.id)).toEqual(['l0', ids[0], 'l1', ids[1]])
    expect(times(cut, 'l0', ids[0]!)).toEqual([[0.2, 0.7], [0.7, 2]])
    expect(changed(p, cut, [0.3, 0.7 - 1 / 30, 0.7, 0.9, 1.5])).toEqual([0, 0, 0, 0, 0])
  })
  test('groups, mattes and linked layers are cut along', () => {
    const p = scene([
      { type: 'group', transform: { rotation: keys([0, 0], [2, 90]) } }, box('#00ff00', { parent: 'l0', transform: { x: 10 } }), box('#0000ff', { parent: 'l0', start: 1.2, transform: { x: -15 } }),
      box('#ffffff', { width: 50, height: 10 }), box('#ff00ff', { width: 90, height: 90, matte: { layer: 'l3' }, transform: { x: 5 } }), box('#ffff00', { parent: 'l3', transform: { y: 30 } }),
    ])
    const { commands, ids } = split(p, ['l0', 'l3'], 1), cut = applyCommands(p, commands)
    expect(ids).toHaveLength(2)
    expect(by(cut, 'l2').parent).toBe(ids[0])
    expect(changed(p, cut, [0.2, 0.97, 1, 1.5])).toEqual([0, 0, 0, 0])
  })
  test('does nothing outside the layer', () => {
    const p = busy()
    expect(split(p, ['l0'], 0.2).commands).toEqual([])
  })
})

test('stagger starts the layers one after the other, in the order given', () => {
  const p = make([shape('a', { start: 1, end: 2 }), shape('b', { start: 0, end: 0.5 }), shape('c', { start: 0.5 })])
  expect(times(applyCommands(p, stagger(p, ['a', 'c', 'b'], 0.1)), 'a', 'c', 'b')).toEqual([[1, 2], [1.1, 4], [1.2, 1.7]])
})

describe('groups', () => {
  const p = scene([
    box('#ff2200', { transform: { x: keys([0, -20], [1, 20]), y: 12, rotation: 10 }, start: 0.5 }),
    { type: 'group', transform: { x: 12, y: -30, rotation: 30, scaleX: 1.5, scaleY: 1.5 }, start: 0.2 }, box('#00ff00', { parent: 'l1', width: 8 }), box('#0000ff', { width: 5, transform: { y: 40 } }),
  ])
  const at = (commands: Command[]) => applyCommands(p, commands)
  test('a layer that goes into a group keeps its place, its angle and its path', () => {
    const now = at(into(p, ['l0'], 'l1', null, 0.9))
    expect(by(now, 'l0').parent).toBe('l1')
    expect(Math.max(...changed(p, now, [0.6, 0.9, 1.4]))).toBeLessThan(8)
    expect(Math.max(...changed(p, applyCommands(now, into(now, ['l0'], null, 'l1', 0.9)), [0.6, 0.9, 1.4]))).toBeLessThan(8)
  })
  test('the order follows the drop', () => {
    expect(at(into(p, ['l3', 'l0'], null, 'l1', 0.9)).scenes[0]!.layers.map((l) => l.id)).toEqual(['l3', 'l0', 'l1', 'l2'])
  })
  test('grouping and ungrouping leave the picture alone', () => {
    const made = group(p, ['l0', 'l3'], 0.9, [5, 5]), now = at(made.commands)
    expect([by(now, 'l0').parent, by(now, 'l3').parent]).toEqual([made.ids[0], made.ids[0]])
    expect(Math.max(...changed(p, now, [0.6, 0.9]))).toBeLessThan(8)
    const apart = ungroup(now, made.ids, 0.9)
    expect(apart.ids.sort()).toEqual(['l0', 'l3'])
    expect(applyCommands(now, apart.commands).scenes[0]!.layers).toHaveLength(4)
    expect(Math.max(...changed(p, at(ungroup(p, ['l1'], 0.9).commands), [0.1, 0.6, 1.4]))).toBeLessThan(8)
  })
  test('deleting takes the contents along, frees linked layers and drops mattes', () => {
    const q = make([shape('m'), shape('user', { matte: { layer: 'm' } }), { type: 'group', id: 'g', name: 'g' }, shape('in', { parent: 'g' }), shape('up', { transform: { x: 50 } }), shape('linked', { parent: 'up', transform: { x: 5 } })])
    const now = applyCommands(q, remove(q, ['m', 'g', 'up'], 0))
    expect(now.scenes[0]!.layers.map((l) => l.id)).toEqual(['user', 'linked'])
    expect([by(now, 'user').matte, by(now, 'linked').parent, by(now, 'linked').transform.x]).toEqual([null, null, 55])
  })
})

describe('layers that name other layers', () => {
  const use = (move: string, params: object) => ({ id: 'm', move, params })
  const p = parseProject({ version: 2, name: 'T', width: 640, height: 360, fps: 30, scenes: [
    { id: 's', duration: 4, camera: { moves: [use('zoomTo', { to: 'button' })] }, transition: { type: 'push', pairs: [{ from: 'button', to: 'there' }] }, layers: [
      shape('button', { is3D: true }), shape('cursor', { moves: [use('cursor', { to: 'button' })] }), shape('tail', { moves: [use('follow', { layer: 'cursor' })] })] },
    { id: 'next', duration: 2, layers: [shape('there')] }] })
  const named = (q: Project, id: string) => layerRefs(q.scenes.flatMap((s) => s.layers).find((l) => l.id === id)!).map((r) => r.id)

  test('every place where a layer or a scene names a layer', () => {
    expect(layerRefs(by(p, 'cursor'))).toEqual([{ path: 'moves.m.params.to', id: 'button' }])
    expect(layerRefs(shape('x', { parent: 'g', matte: { layer: 'm' }, moves: [] }) as unknown as Layer)).toEqual([{ path: 'parent', id: 'g' }, { path: 'matte.layer', id: 'm' }])
    expect(layerRefs(p.scenes[0]!)).toEqual([{ path: 'camera.moves.m.params.to', id: 'button' }, { path: 'transition.pairs.0.from', id: 'button' }, { path: 'transition.pairs.0.to', id: 'there' }])
  })
  test('a copied cursor clicks the copied button, and one copied alone still clicks the first', () => {
    const both = copy(p, ['cursor', 'button', 'tail']), q = applyCommands(p, both.commands)
    expect(named(q, both.ids[0]!)).toEqual([both.ids[1]])
    expect(named(q, both.ids[2]!)).toEqual([both.ids[0]])
    expect(named(q, 'cursor')).toEqual(['button'])
    const alone = copy(p, ['cursor'])
    expect(named(applyCommands(p, alone.commands), alone.ids[0]!)).toEqual(['button'])
  })
  test('pasted into another scene, what did not come along is no longer named', () => {
    const { commands, ids } = paste(p, 'next', take(p, ['cursor', 'tail'])!), q = applyCommands(p, commands)
    expect([named(q, ids[0]!), named(q, ids[1]!)]).toEqual([[], [ids[0]]])
  })
  test('a copied scene looks at its own layers, and hands over to the scene after it', () => {
    const { commands, id } = copyScene(p, 's'), q = applyCommands(p, commands), next = q.scenes[1]!, button = next.layers[0]!.id
    expect([q.scenes.map((s) => s.id), button]).toEqual([['s', id, 'next'], 'button-2'])
    expect(layerRefs(next).map((r) => r.id)).toEqual([button, button, 'there'])
    expect(q.scenes[0]!.transition!.pairs).toEqual([])
  })
  test('a button that is cut in two is clicked in the part that shows at the click', () => {
    const cut = (t: number) => { const { commands, ids } = split(p, ['button'], t); return [applyCommands(p, commands), ids[0]!] as const }
    const [early, second] = cut(0.5), [late] = cut(0.9)
    expect([named(early, 'cursor'), named(late, 'cursor')]).toEqual([[second], ['button']])
    expect(layerRefs(early.scenes[0]!)[0]!.id).toBe(second)
  })
  test('a layer that is cut in two hands over from its second part', () => {
    const match = applyCommands(p, [{ op: 'setScene', scene: 's', set: { transition: { type: 'matchMove', pairs: [{ from: 'button', to: 'there' }] } } }]), { commands, ids } = split(match, ['button'], 0.5), q = applyCommands(match, commands)
    expect(q.scenes[0]!.transition!.pairs).toEqual([{ from: ids[0], to: 'there' }])
    expect(brokenUses(e, dir, q)).toEqual(brokenUses(e, dir, match))
    // The entering side begins the scene, so its first part stays.
    const cut = split(match, ['there'], 0.5)
    expect(applyCommands(match, cut.commands).scenes[0]!.transition!.pairs).toEqual([{ from: 'button', to: 'there' }])
  })
  test('a pair, one half of which is not on screen at the cut, gets a warning at its scene', () => {
    const match = applyCommands(p, [{ op: 'setScene', scene: 's', set: { transition: { type: 'matchMove', pairs: [{ from: 'button', to: 'there' }] } } }, { op: 'setLayer', layer: 'button', set: { end: 1 } }])
    expect(brokenUses(e, dir, match)).toContainEqual(expect.objectContaining({ rule: 'transition', layer: null, scene: 's', problem: expect.stringMatching(/"button".*on screen/) }))
  })
  test('deleting the button leaves the cursor drawing, with a warning', () => {
    const q = applyCommands(p, remove(p, ['button'], 0))
    expect(() => renderFrame(e, dir, q, 1)).not.toThrow()
    expect(brokenUses(e, dir, q)).toContainEqual(expect.objectContaining({ layer: 'cursor', problem: expect.stringMatching(/button/) }))
    // The camera went to it as well. That is said at the scene.
    expect(brokenUses(e, dir, q)).toContainEqual(expect.objectContaining({ layer: null, scene: 's', rule: 'move', problem: expect.stringMatching(/camera.*button/) }))
  })
})
