import type { Anim, Ease } from '../../src/document/schema.ts'
import { seeded, valueAt } from '../../src/engine/animate.ts'

const two = (ease: Ease): Anim<number> => ({ keys: [{ t: 0, v: 10, ease }, { t: 1, v: 20, ease: 'linear' }] })

test('bezier [0,0,1,1] equals linear at .25, .5 and .75', () => {
  for (const t of [0.25, 0.5, 0.75]) expect(valueAt(two({ bezier: [0, 0, 1, 1] }), t)).toBeCloseTo(10 + 10 * t, 4)
})
test('an ease-out curve is ahead of linear', () => {
  expect(valueAt(two({ bezier: [0, 0, 0.2, 1] }), 0.3)).toBeGreaterThan(15)
})
test('hold keeps the first value until the next key', () => {
  expect(valueAt(two('hold'), 0.999)).toBe(10)
  expect(valueAt(two('hold'), 1)).toBe(20)
})
test('a spring passes its target, then ends exactly on it', () => {
  const a = two({ spring: { stiffness: 200, damping: 8, mass: 1 } })
  const all = Array.from({ length: 100 }, (_, i) => valueAt(a, i / 100))
  expect(Math.max(...all)).toBeGreaterThan(21)
  expect(valueAt(a, 1)).toBe(20)
  expect(valueAt(a, 0.99999)).toBeCloseTo(20, 1)
})
test('colours interpolate through OKLab', () => {
  const a: Anim<string> = { keys: [{ t: 0, v: '#0000ff', ease: 'linear' }, { t: 1, v: '#ffff00', ease: 'linear' }] }
  expect(valueAt(a, 0)).toBe('#0000ffff')
  const mid = valueAt(a, 0.5), [r, g, b] = [1, 3, 5].map((i) => parseInt(mid.slice(i, i + 2), 16)) as [number, number, number]
  expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeGreaterThan(30) // plain RGB mixing gives flat grey
})
test('values before the first key and after the last key clamp', () => {
  expect(valueAt(two('linear'), -5)).toBe(10)
  expect(valueAt(two('linear'), 5)).toBe(20)
})
test('seeded is stable, spread out and different per seed', () => {
  expect(seeded(1, 'a', 3)).toBe(seeded(1, 'a', 3))
  expect(seeded(1, 'a', 3)).not.toBe(seeded(2, 'a', 3))
  const all = Array.from({ length: 1000 }, (_, i) => seeded(7, i))
  expect(all.every((x) => x >= 0 && x < 1)).toBe(true)
  expect(all.reduce((s, x) => s + x) / 1000).toBeCloseTo(0.5, 1)
})

const k = <T,>(t: number, v: T) => ({ t, v, ease: 'linear' as const })
test('a point can have keyframes', () => expect(valueAt<[number, number]>({ keys: [k(0, [0, 0]), k(1, [1, 0.5])] }, 0.5)).toEqual([0.5, 0.25]))
test('a path can have keyframes, and holds what it had before and after them', () => {
  const a = { keys: [k(0, 'M0 0L10 0'), k(1, 'M0 10L10 10')] }
  expect(valueAt(a, 0.5)).toBe('M0 5L10 5')
  expect(valueAt(a, -1)).toBe('M0 0L10 0')
  expect(valueAt(a, 2)).toBe('M0 10L10 10')
})
