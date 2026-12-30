import { bounds, fromCmds, outlineOf, toPath } from '../../src/document/outline.ts'
import { mixPath } from '../../src/document/shape-mix.ts'
import { testEngine } from '../helpers/image.ts'

const SQUARE = 'M0 0H100V100H0Z', TRIANGLE = 'M50 0L100 100L0 100Z'
const near = (v: number[]) => v.map((x) => expect.closeTo(x, 0))

test('path text is read as the engine reads it', async () => {
  const { ck } = await testEngine()
  for (const d of [SQUARE, TRIANGLE, 'M10,10 l20-5 h-3v4 z m5 5 1 1 2-2', 'M0 0C10 0 20 10 20 20S30 40 40 40', 'M0 0q10 0 10 10t10 10', 'M10 80Q52.5 10,95 80T180 80', 'M10 30A20 20 0 0 1 50 30A20 20 0 0 1 90 30', 'm.5.5-3 4e1L1e1,2.5.5.6', 'M0 0a25 10 30 1 0 50-25a25 60-30 01 5 5z']) {
    const path = ck.Path.MakeFromSVGString(d)!, want = fromCmds(path.toCmds()), got = outlineOf(d)
    expect(got.map((p) => [p.closed, p.knots.length > 1]), d).toEqual(want.map((p) => [p.closed, true]))
    bounds(got).forEach((v, i) => expect(v, d).toBeCloseTo(bounds(want)[i]!, 1))
  }
})
test.each(['', 'hello', 'M0', 'L10 10', 'M0 0L10', 'M0 0A1 1 0 2 0 5 5'])('%j is no path, or as much of one as makes sense', (d) => expect(() => outlineOf(d)).not.toThrow())

test('halfway between a square and a triangle is a closed path between them', () => {
  const half = outlineOf(mixPath(SQUARE, TRIANGLE, 0.5))
  expect(half).toHaveLength(1)
  expect(half[0]!.closed).toBe(true)
  expect(half[0]!.knots).toHaveLength(4)
  expect(bounds(half)).toEqual(near([0, 0, 100, 100]))
})
test('mixPath at 0 and 1 gives the two paths unchanged', () => {
  expect(mixPath(SQUARE, TRIANGLE, 0)).toBe(SQUARE)
  expect(mixPath(SQUARE, TRIANGLE, 1)).toBe(TRIANGLE)
})
test('the same square, begun at another corner or drawn the other way round, stands still', () => {
  for (const other of ['M100 100H0V0H100Z', 'M0 0V100H100V0Z']) for (const p of [0.25, 0.5]) expect(bounds(outlineOf(mixPath(SQUARE, other, p)))).toEqual(near([0, 0, 100, 100]))
})
test('a part without a partner grows from its own middle', () => {
  const half = outlineOf(mixPath(SQUARE, `${SQUARE}M200 0H300V100H200Z`, 0.5))
  expect(half).toHaveLength(2)
  expect(bounds([half[1]!])).toEqual(near([225, 25, 275, 75]))
})
test('a line that opens or closes on the way, and a path that cannot be read', () => {
  expect(outlineOf(mixPath('M0 0L100 0L100 100', SQUARE, 0.5))).toHaveLength(1)
  expect(mixPath('nonsense', SQUARE, 0.4)).toBe('nonsense')
  expect(mixPath('nonsense', SQUARE, 0.6)).toBe(SQUARE)
})
test('reading gives back what toPath wrote', () => {
  const d = 'M0 0C0 -27.615 100 -27.615 100 0L50 80Z'
  expect(toPath(outlineOf(d))).toBe(d)
})
