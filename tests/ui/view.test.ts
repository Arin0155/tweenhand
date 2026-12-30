import { parseProject } from '../../src/document/schema.ts'
import { rowsOf, snapTo, times } from '../../src/app/ui/timeline/view.ts'

const keys = (...t: number[]) => ({ keys: t.map((t) => ({ t, v: t })) })
const scene = parseProject({ version: 2, name: 'T', width: 100, height: 100, fps: 30, scenes: [{ id: 's', duration: 4, layers: [
  { type: 'shape', id: 'in', name: 'in', parent: 'g', transform: { x: keys(0, 1) } }, { type: 'group', id: 'g', name: 'g', start: 1, end: 3, transform: { opacity: keys(0, 0.5), x: keys(0.5) } },
  { type: 'text', id: 't', name: 't', text: 'a', moves: [{ id: 'in', move: 'wave' }], masks: [{ id: 'm', path: 'M0 0', x: keys(2) }] }, { type: 'shape', id: 'hung', name: 'hung', parent: 'in' },
] }] }).scenes[0]!
const rows = (...open: string[]) => rowsOf(scene, new Set(open)).map((r) => `${'-'.repeat(r.depth)}${r.kind[0]}:${r.id}${r.open === null ? '' : r.open ? ' open' : ' shut'}`)

test('the front layer comes first, and contents are under their group', () => {
  expect(rows()).toEqual(['l:t shut', 'l:g shut'])
  expect(rows('g')).toEqual(['l:t shut', 'l:g open', '-p:transform.x', '-p:transform.opacity', '-l:hung', '-l:in shut'])
  expect(rows('t')).toEqual(['l:t open', '-m:in', '-p:masks.m.x', 'l:g shut'])
})
test('chosen settings replace what a row shows, also when they are not animated', () => {
  const only = new Map([['t', ['transform.rotation']], ['g', ['transform.x']]])
  expect(rowsOf(scene, new Set(['t', 'g']), only).map((r) => r.id)).toEqual(['t', 'transform.rotation', 'g', 'transform.x', 'hung', 'in'])
})
test('snapping finds the nearest edge, keyframe or playhead, and else a whole frame', () => {
  const all = times(scene, new Set(['t']), 2.2)
  expect(all).toEqual(expect.arrayContaining([0, 1, 1.5, 3, 4, 2.2]))
  expect(snapTo([1.02], 0.5, all, 0.05, 30)).toEqual({ dt: expect.closeTo(0.48), at: 1.5 })
  expect(snapTo([0.5, 2], 0.18, all, 0.05, 30)).toEqual({ dt: expect.closeTo(0.2), at: 2.2 })
  expect(snapTo([0.5], 0.111, all, 0.05, 30)).toEqual({ dt: expect.closeTo(0.1), at: null })
})
test('letters with keyframes are folded under their text, each with its settings', () => {
  const s = parseProject({ version: 2, name: 'T', width: 100, height: 100, fps: 30, scenes: [{ id: 's', duration: 4, layers: [
    { type: 'text', id: 't', name: 't', text: 'abc', transform: { x: keys(1) }, letters: [{ id: 'c0', x: keys(0, 1), y: keys(0) }, { id: 'c1' }, { id: 'c2', y: keys(2) }] },
  ] }] }).scenes[0]!, rows = (...open: string[]) => rowsOf(s, new Set(open)).map((r) => `${'-'.repeat(r.depth)}${r.kind}:${r.id}`)
  expect(rows()).toEqual(['layer:t'])
  expect(rows('t')).toEqual(['layer:t', '-property:transform.x', '-letter:letters.c0', '-letter:letters.c2'])
  expect(rows('t', 't/letters.c0')).toEqual(['layer:t', '-property:transform.x', '-letter:letters.c0', '--property:letters.c0.x', '--property:letters.c0.y', '-letter:letters.c2'])
})
