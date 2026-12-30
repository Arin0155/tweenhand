import { newProject, parseProject } from '../../src/document/schema.ts'

const project = (layers: unknown[], scene: object = {}) => ({
  ...newProject({ name: 'T', width: 100, height: 100, fps: 30 }),
  scenes: [{ id: 's', name: 'S', duration: 2, layers, ...scene }],
})
const text = (id: string, more: object = {}) => ({ type: 'text', id, name: id, text: 'Hi', ...more })

test('fills defaults for a minimal text layer', () => {
  const l = parseProject(project([text('a')])).scenes[0]!.layers[0]!
  expect(l.transform.opacity).toBe(1)
  expect(l.transform.scaleX).toBe(1)
  expect(l.transform.anchorX).toBe(0.5)
  expect(l.blend).toBe('normal')
  expect(l.is3D).toBe(false)
  expect(l.end).toBe(2)
})
test('rejects a layer whose end is before its start', () => {
  expect(() => parseProject(project([text('a', { start: 1, end: 0.5 })]))).toThrow('scenes.0.layers.0.end')
})
test('rejects duplicate layer ids within the project', () => {
  expect(() => parseProject(project([text('a'), text('a')]))).toThrow(/duplicate.*"a"/i)
})
test('rejects a parent or matte that does not exist', () => {
  expect(() => parseProject(project([text('a', { parent: 'x' })]))).toThrow('scenes.0.layers.0.parent')
  expect(() => parseProject(project([text('a', { matte: { layer: 'x' } })]))).toThrow('scenes.0.layers.0.matte')
})
test('rejects a parent loop a→b→a', () => {
  expect(() => parseProject(project([text('a', { parent: 'b' }), text('b', { parent: 'a' })]))).toThrow(/loop/)
})
test('rejects NaN, Infinity and a duration of 0', () => {
  expect(() => parseProject(project([text('a', { size: NaN })]))).toThrow('size')
  expect(() => parseProject(project([text('a', { size: Infinity })]))).toThrow('size')
  expect(() => parseProject(project([], { duration: 0 }))).toThrow('duration')
})
test('rejects a misspelled field instead of ignoring it', () => {
  expect(() => parseProject(project([text('a', { colour: '#fff' })]))).toThrow('colour')
})
test('rejects keys that are out of order', () => {
  expect(() => parseProject(project([text('a', { size: { keys: [{ t: 1, v: 1 }, { t: 0, v: 2 }] } })]))).toThrow(/order/)
})
test('rejects mattes that depend on each other in a circle', () => {
  expect(() => parseProject(project([text('a', { matte: { layer: 'b' } }), text('b', { matte: { layer: 'a' } })]))).toThrow(/circle/)
  expect(() => parseProject(project([{ type: 'group', id: 'g', name: 'g' }, text('a', { parent: 'g', matte: { layer: 'g' } })]))).toThrow(/circle/)
})

test('a version 2 project has sound, markers and a camera with a focus, all empty at first', () => {
  const p = parseProject(project([]))
  expect(p.audio).toEqual({ music: null, sounds: [] })
  expect(p.markers).toEqual([])
  expect(p.scenes[0]!.camera).toMatchObject({ focus: 0, aperture: 0 })
  const q = parseProject({ ...project([]), markers: [{ id: 'm', t: 1.5 }], audio: { music: { id: 'song', asset: 'assets/song.mp3' }, sounds: [{ id: 'hit', asset: 'assets/hit.wav', at: 1 }] } })
  expect(q.audio.music).toEqual({ id: 'song', name: '', asset: 'assets/song.mp3', at: 0, from: 0, duration: null, volume: 1, fadeIn: 0, fadeOut: 0, yours: [] })
  expect(q.audio.sounds[0]!.at).toBe(1)
  expect(q.markers).toEqual([{ id: 'm', t: 1.5, name: '', yours: [] }])
})
test('two sounds or two markers with one id are refused', () => {
  const sound = { id: 'x', asset: 'assets/a.wav' }
  expect(() => parseProject({ ...project([]), audio: { music: sound, sounds: [sound] } })).toThrow(/duplicate/)
  expect(() => parseProject({ ...project([]), markers: [{ id: 'm', t: 0 }, { id: 'm', t: 1 }] })).toThrow(/duplicate/)
})
