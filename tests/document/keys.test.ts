import { keyAt, moveKeys, setAt, setEase, toggleKey } from '../../src/document/keys.ts'
import { setPath, setPaths, valueOf } from '../../src/document/settings.ts'
import type { Anim } from '../../src/document/schema.ts'

const SMOOTH = { bezier: [0.65, 0, 0.35, 1] as [number, number, number, number] }
const anim = (...k: [number, number][]): Anim<number> => ({ keys: k.map(([t, v]) => ({ t, v, ease: 'linear' as const })) })
const plain = (a: Anim<number>) => (typeof a === 'number' ? a : a.keys.map((k) => [k.t, k.v]))

test('setAt keeps a plain value plain, and gives an animated one a keyframe at that time', () => {
  expect(setAt<number>(5, 1, 9, 24)).toBe(9)
  expect(plain(setAt(anim([0, 0], [2, 10]), 1, 7, 24))).toEqual([[0, 0], [1, 7], [2, 10]])
  expect(plain(setAt(anim([1, 0], [2, 10]), 0.5, 7, 24))).toEqual([[0.5, 7], [1, 0], [2, 10]])
})
test('half a frame away still counts as the same keyframe, more does not', () => {
  const a = anim([1, 0])
  expect(plain(setAt(a, 1 + 0.45 / 24, 7, 24))).toEqual([[1, 7]])
  expect(plain(setAt(a, 1 + 0.55 / 24, 7, 24))).toHaveLength(2)
  expect([keyAt(a, 1 - 0.45 / 24, 24)?.v, keyAt(a, 1 - 0.55 / 24, 24), keyAt(3, 1, 24)]).toEqual([0, undefined, undefined])
})
test('toggleKey starts an animation, adds the value of that moment, and gives the plain value back with the last keyframe', () => {
  const one = toggleKey<number>(5, 1, 24)
  expect(one).toEqual({ keys: [{ t: 1, v: 5, ease: SMOOTH }] })
  expect(toggleKey(one, 1, 24)).toBe(5)
  expect(plain(toggleKey(anim([0, 0], [2, 10]), 1, 24))).toEqual([[0, 0], [1, 5], [2, 10]])
  expect(plain(toggleKey(anim([0, 0], [2, 10]), 2, 24))).toEqual([[0, 0]])
})
test('moveKeys moves only the chosen keyframes, which replace what they land on', () => {
  const a = anim([0, 1], [1, 2], [2, 3])
  expect(plain(moveKeys(a, [1], 0.5, 24))).toEqual([[0, 1], [1.5, 2], [2, 3]])
  expect(plain(moveKeys(a, [1], 1.01, 24))).toEqual([[0, 1], [2.01, 2]])
  expect(plain(moveKeys(a, [0, 1], 1, 24))).toEqual([[1, 1], [2, 2]])
  expect(plain(moveKeys(a, [0], 5, 24))).toEqual([[1, 2], [2, 3], [5, 1]])
  expect(moveKeys<number>(4, [1], 1, 24)).toBe(4)
})
test('setEase changes the chosen keyframes only', () => {
  const a = setEase(anim([0, 1], [1, 2]), [1], 'hold', 24)
  expect(typeof a === 'object' && a.keys.map((k) => k.ease)).toEqual(['linear', 'hold'])
})
test('setPath builds the change for a setting, and names nothing else', () => {
  const l = { transform: { x: 1, y: 2 }, moves: [{ id: 'a', params: { height: 1, speed: 2 } }, { id: 'b', params: {} }] }
  expect(setPath('size', 4)).toEqual({ size: 4 })
  expect(setPath('moves.a.params.height', 4)).toEqual({ moves: { a: { params: { height: 4 } } } })
  expect(setPaths([['moves.a.at', 1], ['moves.a.params.height', 4], ['transform.x', 3]])).toEqual({ moves: { a: { at: 1, params: { height: 4 } } }, transform: { x: 3 } })
  expect([valueOf(l, 'moves.a.params.speed'), valueOf(l, 'moves.c.params.speed'), valueOf(l, 'transform.y')]).toEqual([2, undefined, 2])
})
