import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { applyCommands, type Command } from '../../src/document/commands.ts'
import { prepareAll } from '../../src/document/recordings.ts'
import type { Project } from '../../src/document/schema.ts'
import { film, ownCache } from '../helpers/film.ts'
import { reviewProject } from '../../src/claude/check.ts'
import { box, scene, testEngine } from '../helpers/image.ts'

const e = await testEngine()
ownCache()
const text = (t: string, more: object = {}) => ({ type: 'text', text: t, font: 'Arimo', size: 40, ...more })
const drift = { x: { keys: [{ t: 0, v: 0, ease: 'linear' }, { t: 10, v: 100, ease: 'linear' }] } }
const moving = box('#334455', { width: 30, height: 30, transform: { ...drift, y: 150 } })
const at = (y: number) => ({ transform: { y } })
const move = (m: string) => ({ moves: [{ id: 'm', move: m, duration: 0.4 }] })

/** rule, a project that breaks it, a similar one that does not */
const rules: [string, object[], object[], object?][] = [
  ['frame', [moving, text('Hello there', { transform: { x: 280 } })], [moving, text('Hello there')]],
  ['reading', [moving, text('one two three four five six', { end: 0.7 })], [moving, text('one two three four five six')]],
  ['overlap', [moving, text('Hello'), text('World', at(8))], [moving, text('Hello'), text('World', at(60))]],
  ['contrast', [moving, text('Hello', { fill: { kind: 'solid', color: '#222222' } })], [moving, text('Hello')]],
  ['font', [moving, text('Hello', { font: 'Nope' })], [moving, text('Hello')]],
  ['characters', [moving, text('Hello \u{10ffff}')], [moving, text('Hello')]],
  ['asset', [moving, { type: 'image', asset: 'assets/none.png', width: 50, height: 50 }], [moving]],
  ['effect', [moving, text('Hello', { effects: [{ id: 'x', effect: 'gone' }] })], [moving, text('Hello', { effects: [{ id: 'x', effect: 'glow' }] })]],
  ['path', [moving, { type: 'shape', shape: 'path', path: 'M0 0H300V40H0Z' }], [moving, { type: 'shape', shape: 'path', path: 'M0 0H300V40H0Z', width: 300, height: 40 }]],
  ['stillness', [text('Hello')], [moving, text('Hello')]],
  ['repetition', [moving, ...['A', 'B', 'C', 'D'].map((t, i) => text(t, { ...at(i * 50 - 75), ...move('blurIn') }))],
    [moving, ...['blurIn', 'lineReveal', 'scalePunch', 'wordCascade'].map((m, i) => text('A', { ...at(i * 50 - 75), ...move(m) }))]],
]
test.each(rules)('%s is found in its bad fixture and absent from its good one', (rule, bad, good) => {
  const found = (layers: object[]) => reviewProject(e, '', scene(layers, { width: 640, height: 360, duration: 4 })).filter((f) => f.rule === rule)
  const hits = found(bad)
  expect(hits.length).toBeGreaterThan(0)
  expect(hits[0]).toMatchObject({ level: expect.stringMatching(/error|warning|note/), problem: expect.any(String), suggestion: expect.any(String) })
  expect(found(good)).toEqual([])
})
test('text in the middle of flying in is not reported as leaving the frame', () => {
  const p = scene([moving, text('Hello', { moves: [{ id: 'm', move: 'explode', duration: 1 }] })], { width: 640, height: 360, duration: 4 })
  expect(reviewProject(e, '', p).filter((f) => f.rule === 'frame')).toEqual([])
})
const rulesFor = (layers: object[], o: object = {}) => reviewProject(e, '', scene(layers, { width: 640, height: 360, duration: 4, ...o })).map((f) => f.rule)
test('light laid over a line through a copy of it does not hide the line\'s own contrast', () => {
  const light = [text('Hello', { id: 'shape' }), box('#eeeeee', { width: 640, height: 360, matte: { layer: 'shape' } })]
  expect(rulesFor([moving, text('Hello', { fill: { kind: 'solid', color: '#cccccc' } }), ...light])).not.toContain('contrast')
})
test('text that only serves as a matte does not count as repetition', () => {
  const copies = ['A', 'B', 'C', 'D'].flatMap((t, i) => [text(t, { id: `m${i}`, ...move('blurIn') }), box('#ffffff', { matte: { layer: `m${i}` } })])
  expect(rulesFor([moving, ...copies])).not.toContain('repetition')
})
test('text the camera has left behind is neither cut off nor being read', () => {
  const x = { keys: [{ t: 0, v: 0, ease: 'hold' }, { t: 2, v: 2000, ease: 'hold' }] }, cam = { scene: { camera: { x } } }
  expect(rulesFor([moving, text('Hello', { is3D: true })], cam)).not.toContain('frame')
  expect(rulesFor([moving, text('one two three four five six seven eight', { is3D: true, size: 20 })], cam)).toContain('reading')
  expect(rulesFor([moving, text('Hello', { transform: { x: 3000 } })])).toContain('frame')
})
test('an empty project is reported, not crashed on', () => {
  expect(reviewProject(e, '', { ...scene([]), scenes: [] })[0]!.problem).toMatch(/no scenes/)
})

const reported = (p: Project, rule: string, sounds?: Map<string, number>) => reviewProject(e, '', p, sounds).filter((f) => f.rule === rule)
const wide = { width: 640, height: 360, duration: 4 }
const two = (transition: object | null, layers: object[] = [moving, text('Hello')], more: object[] = [box('#334455', { id: 'n0', width: 30, transform: { ...drift, y: 150 } }), text('World', { id: 'n1' })]) => {
  const p = scene(layers, { ...wide, scene: { transition } })
  return applyCommands(p, [{ op: 'addScene', scene: { id: 'next', duration: 1, layers: more.map((l, i) => ({ id: `n${i}`, name: `n${i}`, ...l })) } }] as Command[])
}
test('a transition longer than its scenes', () => {
  expect(reported(two({ type: 'dissolve', duration: 3 }), 'transition')[0]!.level).toBe('error')
  expect(reported(two({ type: 'push', duration: 3 }), 'transition')[0]).toMatchObject({ level: 'warning', problem: expect.stringMatching(/push.*3\.0 s.*1\.0 s/), time: 4 })
  expect(reported(two({ type: 'push', duration: 0.6 }), 'transition')).toEqual([])
})
test('text of two scenes that meet in a transition is not taken for a mistake', () => {
  expect(reviewProject(e, '', two({ type: 'blur', duration: 0.8 })).filter((f) => f.level !== 'note')).toEqual([])
})
test('an entrance that is still running when its layer ends', () => {
  const at = (more: object) => reported(scene([moving, text('Hello', { end: 1, ...more })], wide), 'entrance')
  expect(at({ moves: [{ id: 'm', move: 'blurIn', at: 0.5, duration: 0.8 }] })[0]).toMatchObject({ layer: 'l1', time: 0.5 })
  expect(at({ moves: [{ id: 'm', move: 'slide', duration: 1.4 }] })).toHaveLength(1)
  expect(at({ moves: [{ id: 'm', move: 'blurIn', duration: 0.8 }] })).toEqual([])
  expect(at({ moves: [{ id: 'm', move: 'blurIn', at: 0.5, duration: 0.8, params: { direction: 'out' } }, { id: 'w', move: 'wave', duration: 3 }] })).toEqual([])
})
test('a recording that has ended while its layer goes on', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'charm-check-')), file = film(join(dir, 'demo.mp4'), { seconds: 1 })
  const p = (more: object) => scene([moving, { type: 'recording', asset: basename(file), width: 320, height: 180, ...more }], wide)
  await prepareAll(dir, p({}), {})
  const ended = (more: object) => reviewProject(e, dir, p(more)).filter((f) => f.rule === 'recording')
  expect(ended({})[0]).toMatchObject({ layer: 'l1', problem: expect.stringMatching(/3\.0 s/) })
  expect(ended({}) [0]!.time).toBeCloseTo(1, 1)
  expect(ended({ end: 1 })).toEqual([])
  expect(ended({ end: 0.7, speed: 2 })).toHaveLength(1)
})
test('a sound past the end of the video; music may be longer', () => {
  const p = scene([moving], wide), s = (at: number, id = 'a') => ({ id, name: '', asset: `${id}.wav`, at, from: 0, duration: null, volume: 1, fadeIn: 0, fadeOut: 0 }), lengths = new Map([['a.wav', 2], ['m.wav', 60]])
  const found = (sounds: object[]) => reported({ ...p, audio: { music: s(0, 'm'), sounds } } as Project, 'soundEnd', lengths)
  expect(found([s(5)])[0]).toMatchObject({ level: 'warning', problem: expect.stringMatching(/begins at 5\.0 s.*ends at 4\.0 s/) })
  expect(found([s(3)])[0]).toMatchObject({ level: 'note' })
  expect(found([s(1)])).toEqual([])
})
test('markers that nothing happens at', () => {
  const p = scene([moving, text('Hello', { start: 1, moves: [{ id: 'm', move: 'blurIn', at: 0.5, duration: 1 }] })], wide), at = (t: number) => reported({ ...p, markers: [{ id: 'k', t, name: 'Drop', yours: [] }] }, 'marker')
  expect(at(3)[0]).toMatchObject({ level: 'note', time: 3, problem: expect.stringMatching(/Drop/) })
  for (const t of [0.05, 1.05, 1.5, 2.45, 4]) expect(at(t), `${t}`).toEqual([])
})
test('more than 3,000 specks at a time', () => {
  const specks = (more: object) => reported(scene([moving, { type: 'particles', ...more }, { type: 'particles', ...more }], wide), 'specks')
  expect(specks({ amount: 900, life: 2 })[0]).toMatchObject({ level: 'warning', problem: expect.stringMatching(/3[,.]?600/) })
  expect(specks({ amount: 300, life: 2 })).toEqual([])
  expect(specks({ mode: 'burst', amount: 2000 })).toHaveLength(1)
})
test('words that hang on a white card are measured without the card', () => {
  const on = (color: string) => rulesFor([moving, box('#ffffff', { id: 'card', width: 300, height: 120 }), text('Hello', { parent: 'card', fill: { kind: 'solid', color } })])
  expect(on('#111111')).not.toContain('contrast')
  expect(on('#eeeeee')).toContain('contrast')
})
test('cards that lie on each other until they spread are not a mistake', () => {
  const found = (params: object) => rulesFor([moving, { type: 'group', id: 'g', moves: [{ id: 'm', move: 'cardStack', at: 1.5, duration: 1, params }] },
    ...['Mara', 'Jon'].flatMap((name, i) => [{ type: 'group', id: `c${i}`, parent: 'g', transform: { y: i * 120 - 60 } }, box('#223344', { id: `b${i}`, parent: `c${i}`, width: 300, height: 100 }), text(name, { id: `t${i}`, parent: `c${i}`, size: 40 })])], { ...wide, height: 480 })
  expect(found({ offsetY: 4 })).not.toContain('overlap')
  // Here they end on top of each other.
  expect(found({ offsetY: 4, direction: 'out' })).toContain('overlap')
})
test('what the camera leaves outside on its way to a detail is not a mistake, the detail itself is', () => {
  const found = (fill: number, more: object[] = []) => reviewProject(e, '', scene([{ ...moving, is3D: true }, text('Other words', { id: 'other', is3D: true, size: 30, transform: { x: 60, y: 56 } }), text('Detail', { is3D: true, size: 40, transform: { x: 60 } })],
    { ...wide, scene: { camera: { moves: [{ id: 'z', move: 'zoomTo', at: 1, duration: 0.5, params: { to: 'l2', fill } }, ...more] } } })).filter((f) => f.rule === 'frame').map((f) => f.layer)
  expect(found(0.6)).toEqual([])
  expect(found(1.4)).toEqual(['l2'])
})
