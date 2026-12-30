import { copyFileSync, mkdtempSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TextLayer } from '../../src/document/schema.ts'
import { evaluateMoves, unitTimes } from '../../src/catalog/index.ts'
import { brokenUses } from '../../src/engine/broken.ts'
import { renderFrame } from '../../src/engine/render.ts'
import { alongPath, carets, layoutText } from '../../src/engine/text.ts'
import { FONT, matchReference, maxDiff, meanDiff, scene, testEngine } from '../helpers/image.ts'

const e = await testEngine()
const lay = (text: string, more: object = {}) => {
  const p = scene([{ type: 'text', text, font: 'Arimo', size: 100, ...more }])
  return layoutText(e, import.meta.dirname, p, p.scenes[0]!.layers[0] as TextLayer, 0)
}
const finite = (l: ReturnType<typeof lay>) => [l.width, l.height, ...l.glyphs.flatMap((g) => [g.x, g.y, g.width])].every(Number.isFinite)

test('kerning is kept: "AV" is narrower than "A" plus "V"', () => {
  expect(lay('AV').width).toBeLessThan(lay('A').width + lay('V').width - 1)
})
test('glyphs know their character, word and line, also after accents and blank lines', () => {
  const l = lay('éa fi\n\nflow')
  expect(l.glyphs.map((g) => g.char)).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
  expect(l.glyphs.map((g) => g.word)).toEqual([0, 0, 1, 1, 2, 2, 2, 2])
  expect(l.glyphs.map((g) => g.line)).toEqual([0, 0, 0, 0, 2, 2, 2, 2])
  expect(l.lines).toHaveLength(3)
  expect(l.lines[1]!.baseline - l.lines[0]!.baseline).toBeCloseTo(110, 1) // leading 1.1 × size
})
test('"fi flow" maps ligature glyphs to the right word', () => {
  const p = scene([{ type: 'text', text: 'fi flow', font: 'Lig', size: 100 }])
  p.fonts.Lig = '/System/Library/Fonts/Supplemental/Hoefler Text.ttc'
  const l = layoutText(e, '', p, p.scenes[0]!.layers[0] as TextLayer, 0)
  expect(l.glyphs.length).toBeLessThan(6)
  expect(l.glyphs[0]!.word).toBe(0)
  expect(l.glyphs.at(-1)!.word).toBe(1)
})
test('alignment and wrapping place lines in the box', () => {
  const wrapped = lay('one two three', { width: 250, align: 'right' })
  expect(wrapped.width).toBe(250)
  expect(wrapped.lines.length).toBeGreaterThan(1)
  const last = wrapped.glyphs.at(-1)!
  expect(last.x + last.width).toBeCloseTo(250, 0)
})
test('tracking widens text by a share of its size', () => {
  expect(lay('abcd', { tracking: 100 }).width - lay('abcd').width).toBeCloseTo(30, 0)
})
test('empty text, one letter and a 2,000 character line render with finite positions', () => {
  for (const text of ['', ' ', '\n', 'A', 'word '.repeat(400)]) {
    expect(finite(lay(text))).toBe(true)
    renderFrame(e, '', scene([{ type: 'text', text, font: 'Arimo', moves: [{ id: 'm', move: 'wordCascade' }] }]), 0.5)
  }
})
test('emoji and Hindi in a Latin font use a fallback, or appear in layout.missing', () => {
  const l = lay('a🎉 नमस्ते')
  expect(l.missing).toEqual([])
  expect(l.glyphs.every((g) => g.id !== 0)).toBe(true)
  expect(lay('a\u{10ffff}').missing).toEqual(['\u{10ffff}'])
})
test('an unknown font falls back and says so', () => {
  const l = lay('Hi', { font: 'Nope' })
  expect(l.fontMissing).toBe(true)
  expect(l.glyphs).toHaveLength(2)
  expect(lay('Hi').fontMissing).toBe(false)
})
test('a gradient, an outline and a heavier weight each change the picture', () => {
  const draw = (more: object) => renderFrame(e, '', scene([{ type: 'text', text: 'Hi', font: 'Arimo', size: 60, weight: 400, ...more }]), 0)
  const plain = draw({})
  expect(meanDiff(plain, new Uint8Array(plain.length))).toBeGreaterThan(5)
  const grad = { kind: 'linear', stops: [{ at: 0, color: '#ff0000' }, { at: 1, color: '#0000ff' }] }
  for (const more of [{ fill: grad }, { stroke: { width: 4, color: '#00ff00' } }, { weight: 700 }]) expect(meanDiff(plain, draw(more))).toBeGreaterThan(0.5)
  expect(maxDiff(plain, draw({}))).toBe(0)
})
test('the installed font constant exists', () => expect(e.fontBytes(FONT)).not.toBeNull())
test('a font file that appears or changes later is used without a restart', () => {
  const dir = mkdtempSync(join(tmpdir(), 'charm-')), file = join(dir, 'title.ttf')
  const p = scene([{ type: 'text', text: 'Hamburg', font: 'Title', size: 100 }])
  p.fonts.Title = 'title.ttf'
  const now = () => layoutText(e, dir, p, p.scenes[0]!.layers[0] as TextLayer, 0)
  expect(now().fontMissing).toBe(true)
  copyFileSync(FONT, file)
  utimesSync(file, 1000, 1000)
  const first = now()
  expect(first.fontMissing).toBe(false)
  expect(first.width).toBeCloseTo(lay('Hamburg').width, 3)
  copyFileSync('/System/Library/Fonts/SFNSMono.ttf', file)
  expect(now().width).not.toBeCloseTo(first.width, 0)
})
test('text that drifts slowly moves evenly', () => {
  // Letters that snap to whole pixels jump instead of drifting.
  const W = 600, H = 400
  const centre = (px: Uint8Array, axis: 'x' | 'y') => {
    let sum = 0, at = 0
    for (let i = 0; i < W * H; i++) {
      const v = px[i * 4]!
      sum += v
      at += v * (axis === 'x' ? i % W : Math.floor(i / W))
    }
    return at / sum
  }
  for (const size of [40, 160, 300])
    for (const axis of ['x', 'y'] as const) {
      const at = Array.from({ length: 21 }, (_, i) => {
        const p = scene([{ type: 'text', text: 'Hin', font: 'Arimo', size, transform: { [axis]: i * 0.1 } }], { width: W, height: H })
        return centre(renderFrame(e, '', p, 0), axis)
      })
      const worst = Math.max(...at.slice(1).map((v, i) => Math.abs(v - at[i]! - 0.1)))
      expect(worst, `${size} px along ${axis}`).toBeLessThan(0.16)
    }
})

describe('carets', () => {
  const at = (text: string, more: object = {}) => {
    const layout = lay(text, more)
    return { c: carets(layout, text), layout }
  }
  test('there is one before each letter and one after the last', () => {
    const { c, layout } = at('abc')
    expect(c).toHaveLength(4)
    expect(c.map((x) => Math.round(x.x))).toEqual([...layout.glyphs.map((g) => Math.round(g.x)), Math.round(layout.glyphs[2]!.x + layout.glyphs[2]!.width)])
  })
  test('they follow spaces, lines, empty lines and letters of several units', () => {
    const { c, layout } = at('a b\n\n🙂c ')
    expect(c).toHaveLength(10)
    expect(c[2]!.x).toBeCloseTo(layout.glyphs[1]!.x)
    expect(c.map((x) => layout.lines.findIndex((l) => l.top === x.top))).toEqual([0, 0, 0, 0, 1, 2, 2, 2, 2, 2])
    expect(c[7]!.x).toBeGreaterThan(c[5]!.x) // after the smiley, which is two units long
    expect(c[9]!.x).toBeGreaterThan(c[8]!.x) // a space at the end still moves the caret
  })
  test('an empty text has a caret where the first letter will be', () => {
    expect(at('', { align: 'left' }).c).toMatchObject([{ x: 0 }])
  })
})

test('letters are drawn where unitTimes says', () => {
  for (const order of ['forward', 'backward', 'center', 'edges', 'random']) {
    const p = scene([{ type: 'text', text: 'ab cde', font: 'Arimo', size: 100, moves: [{ id: 'in', move: 'blurIn', at: 0.3, duration: 1, params: { order, overlap: 0.4, unit: 'char' } }] }])
    const l = p.scenes[0]!.layers[0] as TextLayer, layout = layoutText(e, '', p, l, 0), units = unitTimes(l, layout, l.moves[0]!, p.seed), seen = (t: number, i: number) => evaluateMoves(l, layout, 0.3 + t, p.seed)[i]!.opacity
    expect(units.map((u) => u.text).join('')).toBe('abcde')
    expect([Math.min(...units.map((u) => u.from)), Math.max(...units.map((u) => u.to))]).toEqual([0, expect.closeTo(1)])
    units.forEach((u, i) => {
      expect(seen(u.from - 0.01, i)).toBe(0)
      expect(seen(u.from + 0.01, i)).toBeGreaterThan(0)
      expect(seen(u.to - 0.01, i)).toBeLessThan(1)
      expect(seen(u.to + 0.001, i)).toBe(1)
    })
  }
  const words = lay('two words'), l = { ...(scene([{ type: 'text', text: 'two words', font: 'Arimo', size: 100 }]).scenes[0]!.layers[0] as TextLayer) }
  expect(unitTimes(l, words, { id: 'x', move: 'wave', at: 0, duration: 1, params: { unit: 'word' } }, 1).map((u) => u.text)).toEqual(['two', 'words'])
  expect(unitTimes(l, words, { id: 'x', move: 'nope', at: 0, duration: 1, params: {} }, 1)).toEqual([])
})

/** Where the middle of each letter's baseline lands, and how much of it shows. */
const stand = (text: string, path: string, more: object = {}, offset: unknown = 0) => {
  const p = scene([{ type: 'text', text, font: 'Arimo', size: 40, along: { path, offset }, ...more }]), l = p.scenes[0]!.layers[0] as TextLayer, layout = layoutText(e, '', p, l, 0)
  return alongPath(e, layout, l, 0, null)!.map((m, i) => { if (!m) return null; const g = layout.glyphs[i]!, x = g.x + g.width / 2, y = g.y; return [m[0]! * x + m[1]! * y + m[3]!, m[4]! * x + m[5]! * y + m[7]!] as const })
}
const ROUND = 'M200 0A200 200 0 1 1 199.99 0Z'
test('text on a path stands on it', () => {
  for (const at of stand('All the way round', ROUND)) expect(Math.abs(Math.hypot(at![0] - 200, at![1] - 200) - 200)).toBeLessThan(0.5)
  const [first] = stand('i', 'M0 50L400 50', { align: 'left' }), [last] = stand('i', 'M0 50L400 50', { align: 'right' }), [mid] = stand('i', 'M0 50L400 50')
  expect([first![1], first![0] < 10, last![0] > 390, Math.round(mid![0])]).toEqual([expect.closeTo(50, 3), true, true, 200])
})
test('text longer than its path stops at the end instead of piling up', () => {
  const all = stand('much longer than this', 'M0 0L200 0', { align: 'left' }), on = all.filter((x) => x)
  expect(on.length).toBeGreaterThan(5)
  expect(all.slice(on.length).every((x) => x === null)).toBe(true)
  expect(new Set(on.map((x) => Math.round(x![0]))).size).toBe(on.length)
})
test('the offset is a share of the path; a closed path has no end', () => {
  expect(stand('i', 'M0 0L400 0', { align: 'left' }, 0.5)[0]![0]).toBeGreaterThan(200)
  expect(stand('i', 'M0 0L400 0', { align: 'left' }, 1)).toEqual([null])
  const once = stand('turn', ROUND, {}, 0.3), again = stand('turn', ROUND, {}, 1.3)
  again.forEach((x, i) => expect(Math.hypot(x![0] - once[i]![0], x![1] - once[i]![1])).toBeLessThan(0.01))
})
test('moves work along the path, and a path that is none leaves the text straight', () => {
  const make = (more: object) => scene([{ type: 'text', text: 'Round', font: 'Arimo', size: 60, ...more }], { width: 480, height: 200 }), at = (p: ReturnType<typeof make>, t: number) => renderFrame(e, '', p, t)
  const path = 'M0 100C100 0 300 0 400 100', moves = [{ id: 'm', move: 'wordCascade', params: {} }]
  expect(maxDiff(at(make({ along: { path }, moves }), 2), at(make({ along: { path } }), 2))).toBe(0)
  expect(maxDiff(at(make({ along: { path }, moves }), 0.2), at(make({ along: { path } }), 0.2))).toBeGreaterThan(50)
  expect(brokenUses(e, '', make({ along: { path: 'nope' } }))[0]!.problem).toMatch(/path/)
  expect(maxDiff(at(make({ along: { path: 'nope' } }), 0), at(make({}), 0))).toBe(0)
  matchReference(e, 'along', at(make({ along: { path } }), 0), 480, 200)
})
