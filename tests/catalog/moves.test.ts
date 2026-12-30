import { allMoves, evaluateMoves, getMove, searchCatalog, withDefaults } from '../../src/catalog/index.ts'
import type { TextLayer } from '../../src/document/schema.ts'
import { brokenUses } from '../../src/engine/broken.ts'
import { renderFrame } from '../../src/engine/render.ts'
import { layoutText } from '../../src/engine/text.ts'
import { matchReference, maxDiff, moveScene, pixel, testEngine } from '../helpers/image.ts'

const e = await testEngine()
const W = 480, H = 200, make = moveScene
const draw = (p: ReturnType<typeof make>, t: number) => renderFrame(e, '', p, t)
const use = (move: string, params: object = {}) => ({ id: 'm', move, duration: 1, params: { ...(move === 'wordSwap' && { words: '1', list: 'Send' }), ...params } })
/** The words that a move needs to show what it does. */
const said = (id: string) => (id === 'counter' ? { text: '$12,480.50' } : {})
/** These end on a look of their own: a bar behind the words, a new colour, a caret, or other words. */
const STAYS = ['highlightSweep', 'colorShift', 'typing', 'wordSwap']

test.each(allMoves.map((m) => m.id))('%s at progress 1, direction in, equals the plain layer', (id) => {
  const same = maxDiff(draw(make([use(id)], said(id)), 1.5), draw(make([], said(id)), 1.5)) === 0
  expect(same).toBe(!STAYS.includes(id))
})
test.each(allMoves.map((m) => m.id))('%s matches its reference image at 25%% and 60%%', (id) => {
  for (const pct of [25, 60]) matchReference(e, `${id}-${pct}`, draw(make([use(id)], said(id)), pct / 100), W, H)
})
test.each(allMoves.filter((m) => !['wave', ...STAYS].includes(m.id)).map((m) => m.id))('%s, direction out, starts as the plain layer', (id) => {
  expect(maxDiff(draw(make([{ ...use(id, { direction: 'out' }), at: 1 }], said(id)), 0.9), draw(make([], said(id)), 0.9))).toBe(0)
})

const started = (params: object, t = 0.12, more: object = {}) => {
  const p = make([use('typewriter', { unit: 'word', overlap: 0, ...params })], { text: 'a b c d e', ...more })
  const l = p.scenes[0]!.layers[0] as TextLayer
  return evaluateMoves(l, layoutText(e, '', p, l, t), t, 1).map((s, i) => (s.opacity > 0 ? i : -1)).filter((i) => i >= 0)
}
test('center order starts with the middle unit', () => expect(started({ order: 'center' })).toEqual([2]))
test('edges order starts with both ends', () => expect(started({ order: 'edges' })).toEqual([0, 4]))
test('backward order starts with the last unit', () => expect(started({ order: 'backward' })).toEqual([4]))
test('random order is stable for a seed and changes with another', () => {
  const order = (seed: number) => {
    const p = make([use('typewriter', { order: 'random', overlap: 0 })], { text: 'abcdefghijkl' }), l = p.scenes[0]!.layers[0] as TextLayer
    return evaluateMoves(l, layoutText(e, '', p, l, 0), 0.5, seed).map((s) => s.opacity).join()
  }
  expect(order(1)).toBe(order(1))
  expect(order(1)).not.toBe(order(2))
})
test('"words" limits a move to the chosen words', () => {
  const p = make([use('blurIn', { words: '2,4-5' })], { text: 'a b c d e' }), l = p.scenes[0]!.layers[0] as TextLayer
  const o = evaluateMoves(l, layoutText(e, '', p, l, 0), 0, 1).map((s) => s.opacity)
  expect(o).toEqual([1, 0, 1, 0, 0])
})
test('two moves combine: opacities multiply', () => {
  const one = [use('blurIn', { unit: 'line' })], p = (moves: object[]) => make(moves, { text: 'a' })
  const at = (q: ReturnType<typeof make>) => { const l = q.scenes[0]!.layers[0] as TextLayer; return evaluateMoves(l, layoutText(e, '', q, l, 0.2), 0.2, 1)[0]!.opacity }
  expect(at(p([one[0]!, { ...one[0]!, id: 'n' }]))).toBeCloseTo(at(p(one)) ** 2, 5)
})
test('an unknown setting is refused and lists the valid names', () => {
  const params = getMove('blurIn').params
  expect(() => withDefaults(params, { bluur: 1 })).toThrow(/bluur.*blur/s)
  expect(() => withDefaults(params, { blur: -5 })).toThrow(/blur.*between/)
  expect(() => withDefaults(params, { unit: 'page' })).toThrow(/char, word, line/)
  expect(withDefaults(params, {}).unit).toBe('char')
})
test('an unknown move lists what exists, and search finds by purpose', () => {
  expect(() => getMove('nope')).toThrow(/lineReveal/)
  expect(searchCatalog('mask reveal')[0]!.id).toBe('lineReveal')
})
const lit = (moves: object[], t: number) => {
  const f = draw(make(moves, { text: 'III', size: 150, tracking: -60 }), t), seen = new Set<string>()
  for (let i = 0; i < f.length; i += 4) if (Math.max(f[i]!, f[i + 1]!, f[i + 2]!) === 255) seen.add([f[i], f[i + 1], f[i + 2]].join())
  return seen
}
const WHITE = '255,255,255', RED = '255,0,0', BLUE = '0,0,255'
const tint = (id: string, color: string, at: number, params: object = {}) => ({ id, move: 'colorShift', at, duration: 0.4, params: { color, ...params } })
test('a second colour shift starts from the first one', () => {
  const both = [tint('a', '#ff0000', 0), tint('b', '#0000ff', 2)]
  expect(lit(both, 1)).toEqual(new Set([RED]))
  expect(lit(both, 3)).toEqual(new Set([BLUE]))
})
test('a colour that comes in and goes out again is there only in between', () => {
  for (const pair of [[tint('a', '#ff0000', 1), tint('b', '#ff0000', 2, { direction: 'out' })], [tint('b', '#00ff00', 2, { direction: 'out' }), tint('a', '#ff0000', 1)]]) {
    expect(lit(pair, 0.5)).toEqual(new Set([WHITE]))
    expect(lit(pair, 1.8)).toEqual(new Set([RED]))
    expect(lit(pair, 3)).toEqual(new Set([WHITE]))
  }
  expect(lit([tint('a', '#ff0000', 1, { direction: 'out' })], 0.5)).toEqual(new Set([RED])) // alone, it is there from the start
})
test('a highlight that sweeps in and out again is there only in between', () => {
  const bar = (id: string, at: number, params: object = {}) => ({ id, move: 'highlightSweep', at, duration: 0.4, params: { color: '#0000ff', ...params } })
  const pair = [bar('a', 1), bar('b', 2, { direction: 'out' })]
  expect(lit(pair, 0.5)).toEqual(new Set([WHITE]))
  expect(lit(pair, 1.8)).toContain(BLUE)
  expect(lit(pair, 3)).toEqual(new Set([WHITE]))
  expect(lit([...pair, bar('c', 3)], 3.8)).toContain(BLUE)
})
test('an outline shows only the outer edge of letters built from overlapping parts', () => {
  const p = (moves: object[]) => make(moves, { text: 'A', font: 'System', size: 220 })
  const solid = draw(p([]), 0), line = draw(p([use('outlineToFill')]), 0), on = (f: Uint8Array, x: number, y: number) => pixel(f, W, x, y)[0]
  let inside = 0, crossed = 0
  for (let y = 8; y < H - 8; y++)
    for (let x = 8; x < W - 8; x++) {
      if (![[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5], [4, 4], [-4, 4], [4, -4], [-4, -4]].every(([dx, dy]) => on(solid, x + dx!, y + dy!) > 250)) continue
      inside++
      if (on(line, x, y) > 40) crossed++
    }
  expect(inside).toBeGreaterThan(1000)
  expect(crossed).toBe(0)
})

const states = (move: string, params: object, text: string, t: number, more: object = {}) => {
  const p = make([use(move, params)], { text, ...more }), l = p.scenes[0]!.layers[0] as TextLayer, layout = layoutText(e, '', p, l, t)
  return evaluateMoves(l, layout, t, 1).map((s, i) => ({ ...s, x: layout.glyphs[i]!.x + (s.matrix?.[3] ?? 0) }))
}
const shown = (text: string, t: number, params: object = {}) => states('counter', { ease: 'linear', ...params }, text, t).map((s, i) => s.show ?? text.replace(/\s/g, '')[i]).join('')
test('the counter keeps the format of the number it counts to', () => {
  expect([shown('$12,480.50', 0), shown('$12,480.50', 0.5), shown('$12,480.50', 1)]).toEqual(['$0.00', '$6,240.25', '$12,480.50'])
  expect(shown('3 of 10', 0.5)).toBe('2of5')
  expect(shown('1.234.567', 0.5)).toBe('617.284')
  expect(shown('2,5 kg', 0.5)).toBe('1,3kg')
  expect(shown('4.8', 0.5)).toBe('2.4')
})
test('the counter counts down, below zero, and from a longer number', () => {
  expect(shown('7', 0.5, { from: 100 })).toBe('54')
  expect(shown('900', 0, { from: 1200 })).toBe('1200')
  expect(shown('10', 0, { from: -20 })).toBe('-20')
  expect([shown('-10', 0, { from: 20 }), shown('-10', 0.9, { from: 20 })]).toEqual(['20', '-7'])
})
test('nothing else moves while it counts, and the sign before the number stays next to it', () => {
  const at = (t: number) => states('counter', { ease: 'linear' }, '$12,480.50 a', t).map((s) => s.x), rest = at(1)
  expect(at(0.5).slice(1)).toEqual(rest.slice(1))
  expect(at(0.5)[0]! - rest[0]!).toBeCloseTo(rest[2]! - rest[1]!, 3)
})
test('a counter without a number and a swap without words are reported', () => {
  const said = (id: string, params: object, text: string) => brokenUses(e, '', make([{ id: 'm', move: id, params }], { text })).map((x) => x.problem).join()
  expect(said('counter', {}, 'Hello')).toMatch(/number/)
  expect(said('counter', { words: '1' }, 'About 40')).toMatch(/number/)
  expect(said('counter', {}, 'About 40')).toBe('')
  expect(said('wordSwap', { words: '1' }, 'Hello')).toMatch(/list/)
})
test('scramble settles letter by letter and keeps capitals', () => {
  const at = (t: number, params: object = {}) => states('scramble', params, 'Ship IT', t).map((s) => s.show)
  expect(at(0).join('')).toMatch(/^[A-Z][a-z]{3}[A-Z]{2}$/)
  const left = [0, 0.3, 0.5, 0.8, 1].map((t) => at(t).filter((x) => x !== null).length)
  expect([left[0], left.at(-1)]).toEqual([6, 0])
  expect(left).toEqual([...left].sort((a, b) => b - a))
  expect(at(0.1)).toEqual(at(0.1))
  expect(at(0.02)).not.toEqual(at(0.12))
  expect(at(0, { set: 'numbers' }).join('')).toMatch(/^\d{6}$/)
  expect(states('scramble', {}, 'Ship IT', -0.1).every((s) => s.opacity === 0)).toBe(true)
})
test('your own mix: every setting is there at the start and gone at the end', () => {
  const [a] = states('animator', { x: 10, y: 0, rotation: 90, skew: 5, opacity: 0.5, blur: 8, color: '#ff0000', overlap: 1, ease: 'linear' }, 'a', 0)
  expect(a).toMatchObject({ opacity: 0.5, blur: 8, tints: [{ to: '#ff0000', amount: 1 }] })
  expect(a!.matrix!.slice(0, 2).map((v) => Math.round(v * 10) / 10)).toEqual([0, -1])
  const p = [use('animator', { color: '#ff0000', y: 0, opacity: 1 })]
  expect(lit(p, 0)).toEqual(new Set([RED]))
  expect(lit(p, 2)).toEqual(new Set([WHITE]))
  expect(lit([{ ...use('animator', { color: '#ff0000', y: 0, opacity: 1, direction: 'out' }), at: 1 }], 0.5)).toEqual(new Set([WHITE]))
})
test.each([['left', [0, 20, 40]], ['center', [-20, 0, 20]], ['right', [-40, -20, 0]]])('tracking pushes the letters after it, aligned %s', (align, by) => {
  const at = (params: object) => states('animator', { y: 0, opacity: 1, overlap: 1, ...params }, 'abc', 0, { align }).map((s) => s.x), rest = at({})
  expect(at({ tracking: 20 }).map((x, i) => Math.round((x - rest[i]!) * 100) / 100 + 0)).toEqual(by)
})

/** The columns where white shows, as runs of one word each. */
const spans = (p: ReturnType<typeof make>, t: number) => {
  const f = draw(p, t), lit = Array.from({ length: W }, (_, x) => Array.from({ length: H }, (_, y) => pixel(f, W, x, y)[0]).some((v) => v > 40)), out: [number, number][] = []
  lit.forEach((on, x) => { if (on) out.length && x - out.at(-1)![1] < 9 ? (out.at(-1)![1] = x) : out.push([x, x]) })
  return out
}
test.each(['left', 'center', 'right'])('word swap makes room for the new word, aligned %s', (align) => {
  const p = make([use('wordSwap', { words: '2', list: 'really good', style: 'fade' })], { text: 'Go now ok', size: 40, align }), end = (t: number) => spans(p, t).at(-1)!, all = [0, 0.5, 0.6, 0.65, 0.7, 0.75, 0.8, 0.9, 1].map(end)
  const by = all.map((x) => x[1]), up = by.at(-1)! > by[0]! ? 1 : -1
  expect(by[1]).toBe(by[0])
  if (align !== 'right') {
    expect(by.at(-1)! - by[0]!).toBeGreaterThan(30)
    expect(by).toEqual([...by].sort((a, b) => (a - b) * up))
    expect(new Set(by).size).toBeGreaterThan(4)
  } else expect(new Set(by).size).toBe(1)
})
test('after the swap it is the text with the other words, also for later moves', () => {
  const swap = use('wordSwap', { words: '2', list: 'soon' }), same = (a: ReturnType<typeof make>, b: ReturnType<typeof make>, t: number) => maxDiff(draw(a, t), draw(b, t)), text = 'Ship now ok'
  expect(same(make([swap], { text }), make([], { text }), 0.5)).toBe(0)
  expect(same(make([swap], { text }), make([], { text: 'Ship soon ok' }), 1.2)).toBeLessThanOrEqual(2)
  const wave = { id: 'n', move: 'blurIn', at: 1.5, duration: 1, params: { direction: 'out' } }
  expect(same(make([swap, wave], { text }), make([wave], { text: 'Ship soon ok' }), 2)).toBeLessThanOrEqual(2)
})
test('several words take turns, and the last one stays', () => {
  const p = make([{ ...use('wordSwap', { words: '1', list: 'two, three , four' }), duration: 3 }], { text: 'one', align: 'left' }), is = (t: number, text: string) => maxDiff(draw(p, t), draw(make([], { text, align: 'left' }), t))
  // Moved by less than a pixel: the box of the layer is still the one of the first word.
  expect(spans(p, 1.3)[0]![1]).not.toBe(spans(p, 0.3)[0]![1])
  expect(is(0.3, 'one')).toBe(0)
  expect(spans(p, 3.5)).toEqual(spans(p, 3))
})
