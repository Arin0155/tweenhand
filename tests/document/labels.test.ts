import { applyCommands } from '../../src/document/commands.ts'
import { describePath, describeValue } from '../../src/document/labels.ts'
import { newProject } from '../../src/document/schema.ts'

const p = applyCommands(newProject({ name: 'T', width: 640, height: 360, fps: 30 }), [{ op: 'addScene', scene: { id: 's', duration: 2, layers: [
  { type: 'text', id: 't', name: 'Title', text: 'Hi', moves: [{ id: 'm', move: 'wave' }], effects: [{ id: 'g', effect: 'glow' }, { id: 'own', effect: 'myEffect' }], masks: [{ id: 'k', path: 'M0 0' }] },
] } }])

test('describePath uses the words of the settings panel and the catalog', () => {
  const say = (path: string, id = 't') => describePath(p, id, path)
  expect(['size', 'transform.x', 'transform.opacity', 'fill.color', 'end', '*'].map((x) => say(x))).toEqual(['Size', 'Position X', 'Opacity', 'Colour', 'End', 'All of it'])
  expect(['moves.m', 'moves.m.params.amplitude', 'moves.m.at', 'effects.g', 'masks.k.feather'].map((x) => say(x))).toEqual(['Wave', 'Wave height', 'Wave start', 'Glow', 'Mask feather'])
  expect(['effects.own.params.big', 'moves.gone.params.height', 'some.newThing'].map((x) => say(x))).toEqual(['My effect big', 'Move height', 'New thing'])
  expect(['duration', 'camera.zoom'].map((x) => say(x, 's'))).toEqual(['Length', 'Camera zoom'])
})
test('describeValue writes values the way the panel shows them', () => {
  expect([describeValue('size', 300), describeValue('transform.opacity', 0.5), describeValue('transform.rotation', 12.345), describeValue('start', 1.25)]).toEqual(['300', '50 %', '12.35°', '1.25 s'])
  expect([describeValue('size', { keys: [] }), describeValue('fill', { kind: 'linear' }), describeValue('fill', { kind: 'solid', color: '#ff0000' }), describeValue('stroke', null), describeValue('is3D', true), describeValue('x', undefined)]).toEqual(['animated', 'a gradient', '#ff0000', 'none', 'on', 'none'])
  expect(describeValue('text', 'A very long line of words that goes on and on')).toBe('“A very long line of words th…”')
})
test('letters, transitions, the path of a text and camera moves have names too', () => {
  const q = applyCommands(p, [
    { op: 'setLayer', layer: 't', set: { letters: [{ id: 'c0' }, { id: 'c7' }], along: { path: 'M0 0L9 9' } } },
    { op: 'setScene', scene: 's', set: { transition: { type: 'push' }, camera: { moves: [{ id: 'z', move: 'zoomTo' }] } } },
  ]), say = (path: string, id = 't') => describePath(q, id, path)
  expect(['letters.c7.x', 'letters.c0.rotation', 'letters.c0', 'letters', 'along', 'along.path', 'along.offset', 'behind'].map((x) => say(x))).toEqual(['Letter 2, position X', 'Letter 1, rotation', 'Letter 1', 'Letters', 'Path of the text', 'Path of the text', 'Place on the path', 'Behind the scenes'])
  expect(['transition', 'transition.duration', 'transition.params.gap', 'transition.pairs', 'camera.moves.z.duration', 'camera.moves.z.params.fill'].map((x) => say(x, 's'))).toEqual(['Transition', 'Transition length', 'Transition gap between them', 'Transition layers', 'Zoom to a layer length', 'Zoom to a layer part of the frame it fills'])
  expect(['letters.c0.opacity', 'letters.c0.rotation', 'transition.duration', 'camera.moves.z.at', 'along.offset'].map((x) => describeValue(x, 0.5))).toEqual(['50 %', '0.5°', '0.5 s', '0.5 s', '50 %'])
  expect(describeValue('fill.from', [0, 0.5])).toBe('0 %, 50 %')
})
