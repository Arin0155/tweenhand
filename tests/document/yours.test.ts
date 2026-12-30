import { applyCommands, type Command } from '../../src/document/commands.ts'
import { newProject, type Project } from '../../src/document/schema.ts'
import { changedPaths, clashes, markYours } from '../../src/document/yours.ts'

const text = (id: string, more: object = {}) => ({ type: 'text', id, name: id, text: 'Hello', ...more })
const make = (layers: object[], more: object = {}) =>
  applyCommands(newProject({ name: 'T', width: 640, height: 360, fps: 30 }), [{ op: 'addScene', scene: { id: 's', duration: 2, layers, ...more } }])
const layer = (p: Project, id: string) => p.scenes.flatMap((s) => s.layers).find((l) => l.id === id)!
/** What the user does by hand, marks included. */
const byHand = (p: Project, ...c: Command[]) => markYours(p, applyCommands(p, c))
const claude = (p: Project, ...c: Command[]) => clashes(p, applyCommands(p, c, { by: 'claude' })).map((x) => `${x.id} ${x.path}`)
const set = (id: string, change: object): Command => ({ op: 'setLayer', layer: id, set: change })

test('changedPaths names a property, a move setting, an effect and a mask', () => {
  const move = (params: object) => ({ moves: [{ id: 'm', move: 'blurIn', params }] })
  const a = layer(make([text('t', { ...move({ blur: 4 }), effects: [{ id: 'glow', effect: 'glow' }], masks: [{ id: 'k', path: 'M0 0' }] })]), 't')
  const b = layer(make([text('t', { ...move({ blur: 9 }), size: 90, transform: { x: 5 }, name: 'New name', locked: true, hidden: true, masks: [{ id: 'k', path: 'M1 1' }], fill: { kind: 'solid', color: '#000000' } })]), 't')
  expect(changedPaths(a, b).sort()).toEqual(['effects.glow', 'fill.color', 'masks.k.path', 'moves.m.params.blur', 'size', 'transform.x'])
  expect(changedPaths(undefined, b)).toEqual(['*'])
  expect(changedPaths(a, a)).toEqual([])
  // Animated values, and fills of another kind, count as one value.
  const keys = { keys: [{ t: 0, v: 1, ease: 'linear' }, { t: 1, v: 2, ease: 'linear' }] }, gradient = { kind: 'linear', stops: [{ at: 0, color: '#000000' }, { at: 1, color: '#ffffff' }] }
  expect(changedPaths(a, layer(make([text('t', { ...move({ blur: 4 }), effects: a.effects, masks: a.masks, size: keys, fill: gradient })]), 't')).sort()).toEqual(['fill', 'size'])
})
test('the order of effects counts as a change of the list', () => {
  const fx = (...ids: string[]) => layer(make([text('t', { effects: ids.map((id) => ({ id, effect: id })) })]), 't')
  expect(changedPaths(fx('glow', 'blur'), fx('blur', 'glow'))).toEqual(['effects'])
})
test('moving a headline by hand lets Claude recolour it but not move, retime or delete it', () => {
  const p = byHand(make([text('t'), text('u')]), set('t', { transform: { x: 40 } }))
  expect(layer(p, 't').yours).toEqual(['transform.x'])
  expect(claude(p, set('t', { fill: { color: '#ff0000' } }), set('t', { transform: { y: 9 } }), set('u', { transform: { x: 1 } }))).toEqual([])
  expect(claude(p, set('t', { transform: { x: 0 } }))).toEqual(['t transform.x'])
  expect(claude(p, set('t', { start: 0.5 }))).toEqual(['t start'])
  expect(claude(p, { op: 'removeLayer', layer: 't' })).toEqual(['t *'])
})
test('removing a layer and adding it again does not lose its marks', () => {
  const p = byHand(make([text('t')]), set('t', { transform: { x: 40 } })), { yours: _, locked: __, ...copy } = layer(p, 't')
  expect(claude(p, { op: 'removeLayer', layer: 't' }, { op: 'addLayer', scene: 's', layer: copy })).toEqual(['t *'])
})
test('a mark on one setting also protects the move that holds it', () => {
  const p = byHand(make([text('t', { moves: [{ id: 'm', move: 'blurIn', params: { blur: 4 } }] })]), set('t', { moves: [{ id: 'm', move: 'blurIn', params: { blur: 9 } }] }))
  expect(layer(p, 't').yours).toEqual(['moves.m.params.blur'])
  expect(claude(p, set('t', { moves: [] }))).toEqual(['t moves.m'])
  expect(claude(p, set('t', { moves: [...layer(p, 't').moves, { id: 'n', move: 'wave' }] }))).toEqual([])
})
test('a layer you added is yours as a whole', () => {
  const p = byHand(make([]), { op: 'addLayer', scene: 's', layer: text('t') })
  expect(layer(p, 't').yours).toEqual(['*'])
  expect(claude(p, set('t', { text: 'Other' }))).toEqual(['t text'])
  const q = byHand(p, { op: 'addScene', scene: { id: 'z', duration: 1, layers: [text('v')] } })
  expect([q.scenes[1]!.yours, layer(q, 'v').yours]).toEqual([['*'], ['*']])
})
test('a scene that gets shorter or longer by hand does not mark the layers that fill it', () => {
  const p = byHand(make([text('t'), text('u', { end: 1 })]), { op: 'setScene', scene: 's', set: { duration: 3 } })
  expect([p.scenes[0]!.yours, layer(p, 't').yours, layer(p, 't').end]).toEqual([['duration'], [], 3])
  expect(claude(p, { op: 'setScene', scene: 's', set: { duration: 1 } })).toEqual(['s duration'])
})
test('a locked layer cannot be shortened by its scene or used as a matte', () => {
  const p = make([text('t', { locked: true }), text('u')])
  expect(clashes(p, applyCommands(p, [{ op: 'setScene', scene: 's', set: { duration: 1 } }], { by: 'claude' }))).toMatchObject([{ id: 't', path: 'end', from: 2, to: 1, locked: true }])
  expect(claude(p, { op: 'setScene', scene: 's', set: { duration: 3 } })).toEqual([])
  expect(clashes(p, applyCommands(p, [set('u', { matte: { layer: 't' } })], { by: 'claude' }))).toMatchObject([{ id: 't', path: 'matte', locked: true }])
  expect(clashes(p, applyCommands(p, [set('u', { matte: { layer: 't', show: true } })], { by: 'claude' }))).toEqual([]) // it looks the same as before
})
test('a locked scene refuses every change', () => {
  const p = make([text('t')], { locked: true }), by = { by: 'claude' as const }
  const tries: Command[] = [set('t', { size: 9 }), set('t', { name: 'x' }), { op: 'removeLayer', layer: 't' }, { op: 'moveLayer', layer: 't', index: 0 }, { op: 'addLayer', scene: 's', layer: text('u') }, { op: 'setScene', scene: 's', set: { duration: 5 } }, { op: 'removeScene', scene: 's' }, { op: 'moveScene', scene: 's', index: 0 }]
  for (const c of tries) expect(() => applyCommands(p, [c], by), c.op).toThrow(/scene "s" is locked by the user/)
})
test('Claude cannot clear your marks, or unlock a layer or scene', () => {
  const p = byHand(make([text('t')]), set('t', { size: 50 })), by = { by: 'claude' as const }
  const tries: Command[] = [
    set('t', { yours: [] }), set('t', { locked: true }), { op: 'setScene', scene: 's', set: { yours: [] } }, { op: 'setScene', scene: 's', set: { locked: false } },
    { op: 'addLayer', scene: 's', layer: text('u', { yours: ['size'] }) }, { op: 'addScene', scene: { id: 'z', duration: 1, layers: [text('u', { locked: true })] } }, { op: 'addScene', scene: { id: 'z', duration: 1, layers: [], locked: true } },
  ]
  for (const c of tries) expect(() => applyCommands(p, [c], by), JSON.stringify(c)).toThrow(/only the user/)
  // You can: the marks go, and no new ones come.
  expect(layer(byHand(p, set('t', { yours: [] })), 't').yours).toEqual([])
})

describe('sounds and markers', () => {
  const project = (set: object): Command => ({ op: 'setProject', set })
  const p = applyCommands(make([]), [project({ audio: { music: { id: 'song', asset: 'assets/song.wav' }, sounds: [{ id: 'click', asset: 'assets/click.wav' }] }, markers: [{ id: 'beat', t: 1 }] })])
  test('what you set by hand is asked about, and the rest is not', () => {
    const q = byHand(p, project({ audio: { music: { volume: 0.3 } } }), project({ markers: { beat: { t: 1.2 } } }))
    expect([q.audio.music!.yours, q.audio.sounds[0]!.yours, q.markers[0]!.yours]).toEqual([['volume'], [], ['t']])
    expect(claude(q, project({ audio: { music: { volume: 1, fadeOut: 2 }, sounds: { click: { volume: 0.5 } } }, markers: { beat: { t: 2 } } }))).toEqual(['song volume', 'beat t'])
    expect(claude(q, project({ audio: { music: { fadeOut: 2 }, sounds: [] } }))).toEqual([])
  })
  test('what you added is not removed or replaced without asking', () => {
    const q = byHand(p, project({ markers: { drop: { id: 'drop', t: 3 } }, audio: { sounds: { pop: { id: 'pop', asset: 'assets/pop.wav' } } } }))
    expect(claude(q, project({ markers: [], audio: { sounds: [] } }))).toEqual(['pop *', 'drop *'])
    expect(claude(q, project({ markers: { more: { id: 'more', t: 4 } } }))).toEqual([])
    // A sound that becomes the music is still the same sound.
    expect(byHand(q, project({ audio: { music: q.audio.sounds[1], sounds: [q.audio.sounds[0], q.audio.music] } })).audio.sounds.find((s) => s.id === 'song')!.yours).toEqual([])
  })
  test('Claude cannot set the marks itself', () => {
    for (const set of [{ audio: { music: { yours: [] } } }, { audio: { sounds: [{ id: 'click', asset: 'assets/click.wav', yours: [] }] } }, { markers: { beat: { yours: ['*'] } } }])
      expect(() => applyCommands(p, [project(set)], { by: 'claude' })).toThrow(/only the user/)
  })
})
