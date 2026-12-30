import { allMoves, layerMoves } from '../../src/catalog/index.ts'
import { applyCommands, type Command } from '../../src/document/commands.ts'
import type { Layer, Project, TextLayer } from '../../src/document/schema.ts'
import { convertMove } from '../../src/engine/convert.ts'
import { renderFrame } from '../../src/engine/render.ts'
import { box, maxDiff, meanDiff, pixel, scene, testEngine } from '../helpers/image.ts'

const e = await testEngine(), size = { width: 480, height: 200, duration: 2 }
const layerOf = (p: Project, id: string): Layer => p.scenes[0]!.layers.find((l) => l.id === id)!
const words = (moves: object[], more: object = {}) => scene([{ type: 'text', text: 'Ship it', font: 'Arimo', size: 70, moves, ...more }], size)
const move = (id: string, more: object = {}) => ({ id: 'm', move: id, duration: 1, at: 0.1, ...more })
const converted = (p: Project, layer = 'l0', use = 'm') => {
  const made = convertMove(e, '', p, layer, use)
  if (!Array.isArray(made)) throw new Error(made.refused)
  return applyCommands(p, made as Command[])
}
const keysIn = (v: unknown): number => (typeof v !== 'object' || v === null ? 0 : 'keys' in v ? (v.keys as unknown[]).length : Object.values(v).reduce((n: number, x) => n + keysIn(x), 0))
/** The largest difference between two films, frame by frame. */
const apart = (a: Project, b: Project, o = {}) => Math.max(...Array.from({ length: 20 }, (_, i) => meanDiff(renderFrame(e, '', a, i / 15, o), renderFrame(e, '', b, i / 15, o))))

test('a letter follows its own settings, about its own middle', () => {
  const lit = (letters: object[]) => renderFrame(e, '', scene([{ type: 'text', text: 'II', font: 'Arimo', size: 80, letters }], { width: 200, height: 200 }), 0)
  const ink = (f: Uint8Array) => { const xs: number[] = [], ys: number[] = []; for (let y = 0; y < 200; y++) for (let x = 0; x < 200; x++) if (pixel(f, 200, x, y)[0] > 128) xs.push(x), ys.push(y); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }
  const [l, t, r, b] = ink(lit([])) as [number, number, number, number]
  expect(ink(lit([{ id: 'a' }, { id: 'b', x: 20 }]))).toEqual([l, t, r + 20, b])
  const big = ink(lit([{ id: 'a', opacity: 0 }, { id: 'b', scaleY: 2 }])) as [number, number, number, number]
  expect(big[0]).toBeGreaterThan((l + r) / 2)
  expect(Math.abs(big[1] - (t - (b - t) / 2))).toBeLessThanOrEqual(1), expect(Math.abs(big[3] - (b + (b - t) / 2))).toBeLessThanOrEqual(1)
  expect(pixel(lit([{ id: 'a', color: '#ff0000' }, { id: 'b' }]), 200, l + 4, 100)).toEqual([255, 0, 0])
  // More or fewer entries than letters do no harm.
  expect(ink(lit([{ id: 'a' }]))).toEqual([l, t, r, b])
  expect(ink(lit(['a', 'b', 'c'].map((id) => ({ id }))))).toEqual([l, t, r, b])
})

const cannot = ['wordSwap', 'counter', 'scramble', 'highlightSweep']
test.each(allMoves.map((x) => x.id).filter((x) => !cannot.includes(x)))('%s looks the same as keyframes', (id) => {
  const p = words([move(id, id === 'typing' ? { params: { caret: false } } : id === 'weightShift' ? {} : {})]), q = converted(p)
  expect(layerOf(q, 'l0').moves).toEqual([])
  expect(apart(p, q)).toBeLessThan(0.6)
})
test.each(['lineReveal', 'explode', 'blurIn', 'animator'])('%s going out looks the same too', (id) => {
  const p = words([move(id, { params: { direction: 'out', ...(id === 'animator' ? { y: 40, rotation: 200 } : {}) } })])
  expect(apart(p, converted(p))).toBeLessThan(0.6)
})
test.each(cannot)('%s says why it cannot', (id) => {
  const p = words([move(id, { params: id === 'wordSwap' ? { list: 'Go' } : {} })], id === 'counter' ? { text: '12 it' } : {})
  expect(convertMove(e, '', p, 'l0', 'm')).toEqual({ refused: expect.stringMatching(/keyframes/) })
})
test('a caret, a colour over a gradient, and a loop say why too', () => {
  const no = (p: Project) => expect(convertMove(e, '', p, 'l0', 'm')).toEqual({ refused: expect.stringMatching(/keyframes/) })
  no(words([move('typing')]))
  no(words([move('colorShift')], { fill: { kind: 'linear', stops: [{ at: 0, color: '#ff0000' }, { at: 1, color: '#0000ff' }] } }))
  no(words([move('lineReveal'), { id: 'n', move: 'loop' }]))
  expect(() => convertMove(e, '', words([]), 'l0', 'm')).toThrow(/no move/)
  expect(() => convertMove(e, '', words([]), 'zz', 'm')).toThrow(/no layer/)
})
test('few keyframes, not one per frame', () => {
  expect(keysIn((layerOf(converted(words([move('lineReveal')])), 'l0') as TextLayer).letters)).toBeLessThan(6 * 6)
  expect(keysIn(layerOf(converted(scene([box('#ffffff', { moves: [move('slide')] })], size)), 'l0'))).toBeLessThanOrEqual(4)
})
test('a second move on the layer keeps working on top', () => {
  const p = words([move('blurIn'), { id: 'w', move: 'wave', duration: 2 }]), q = converted(p)
  expect(layerOf(q, 'l0').moves.map((x) => x.id)).toEqual(['w'])
  expect(apart(p, q)).toBeLessThan(0.6)
  expect(apart(p, converted(q, 'l0', 'w'))).toBeLessThan(0.8)
})
test('keyframes that the letters had stay as they were where the move does nothing', () => {
  const opacity = { keys: [{ t: 0, v: 0.2, ease: 'linear' }, { t: 1.5, v: 1, ease: 'hold' }] }
  const p = words([move('wave', { params: { tilt: 0 } })], { letters: [...'Shipit'].map((_, i) => ({ id: `c${i}`, opacity })) }), q = converted(p)
  expect((layerOf(q, 'l0') as TextLayer).letters[2]).toMatchObject({ id: 'c2', opacity })
  expect(apart(p, q)).toBeLessThan(0.6)
})

const shape = (moves: object[], more: object = {}) => scene([box('#ffffff', { width: 120, height: 80, radius: 10, moves, ...more })], size)
test.each(layerMoves.filter((x) => x.for === 'layer' && !x.children && !['loop', 'flip', 'drawOn', 'follow', 'cursor'].includes(x.id)).map((x) => x.id))('%s on a layer looks the same as keyframes', (id) => {
  const p = shape([move(id)], { transform: { x: { keys: [{ t: 0, v: -30, ease: 'linear' }, { t: 1.4, v: 30, ease: 'linear' }] }, rotation: 5 } }), q = converted(p)
  expect(layerOf(q, 'l0').moves).toEqual([])
  expect(apart(p, q)).toBeLessThan(0.6)
})
test.each(['in', 'out'])('a wipe %s does not cut off a shadow while all of it shows', (direction) => {
  const p = shape([move('wipe', { params: { direction } })], { effects: [{ id: 's', effect: 'glow' }], stroke: { width: 12, color: '#ff0000' } })
  expect(apart(p, converted(p))).toBeLessThan(0.6)
})
test('drawing a line becomes the line\'s own keyframes, but not with a fill', () => {
  const line = { fill: null, stroke: { width: 8, color: '#ff0000' } }, p = shape([move('drawOn')], line)
  expect(apart(p, converted(p))).toBeLessThan(0.6)
  expect(convertMove(e, '', shape([move('drawOn')], { stroke: line.stroke }), 'l0', 'm')).toEqual({ refused: expect.stringMatching(/fill/) })
})
test('a turn in space needs a 3D layer', () => {
  expect(convertMove(e, '', shape([move('flip')]), 'l0', 'm')).toEqual({ refused: expect.stringMatching(/3D/) })
  const p = shape([move('flip')], { is3D: true })
  expect(apart(p, converted(p))).toBeLessThan(0.6)
})
test('follow and cursor become a path, and what the cursor clicks is still pressed', () => {
  const p = scene([box('#3060c0', { width: 100, height: 60, transform: { x: 80 } }), box('#ffffff', { moves: [move('cursor', { params: { to: 'l0' } })], transform: { x: -120, y: 50 } })], size), q = converted(p, 'l1')
  expect(layerOf(q, 'l0').moves.map((x) => x.move)).toEqual(['press'])
  expect(apart(p, q)).toBeLessThan(0.6)
  const run = { x: { keys: [{ t: 0, v: -150, ease: 'linear' }, { t: 1, v: 100, ease: 'linear' }] } }
  const f = scene([box('#3060c0', { transform: run }), box('#ffffff', { moves: [move('follow', { params: { layer: 'l0' } })], transform: { y: 50 } })], size)
  expect(apart(f, converted(f, 'l1'))).toBeLessThan(0.6)
})
test.each([['cardStack', {}], ['fade', { each: 'children' }], ['slide', { each: 'children' }]])('%s goes to each layer of its group', (id, params) => {
  const p = scene([{ type: 'group', moves: [move(id, { params })] }, ...[-120, 0, 120].map((x) => box('#ffffff', { width: 80, height: 80, parent: 'l0', transform: { x } }))], size), q = converted(p)
  expect(layerOf(q, 'l0').moves).toEqual([])
  expect(['l1', 'l2', 'l3'].every((x) => keysIn(layerOf(q, x).transform) + keysIn(layerOf(q, x).effects) > 0)).toBe(true)
  expect(apart(p, q)).toBeLessThan(0.6)
})
test('a layer that does not begin on a frame, late in the video, still matches', () => {
  const p = words([move('explode', { at: 0 })], { start: 0.217 })
  // A quarter of a pixel, which nobody sees, changes a sharp edge by up to 64.
  expect(maxDiff(renderFrame(e, '', p, 0.6), renderFrame(e, '', converted(p), 0.6))).toBeLessThanOrEqual(64)
  expect(apart(p, converted(p))).toBeLessThan(0.6)
})
