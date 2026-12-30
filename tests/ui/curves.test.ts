import type { Ease } from '../../src/document/schema.ts'
import { valueAt } from '../../src/engine/animate.ts'
import { curvePoints, easeFrom, handles } from '../../src/app/ui/curves/view.ts'

const spring: Ease = { spring: { stiffness: 320, damping: 15, mass: 1 } }
const a = { keys: [{ t: 0, v: 0, ease: { bezier: [0.65, 0, 0.35, 1] } as Ease }, { t: 1, v: 10, ease: 'hold' as Ease }, { t: 2, v: -5, ease: spring }, { t: 3, v: 5, ease: 'linear' as Ease }] }

test('curvePoints matches valueAt for bezier, hold and spring', () => {
  const points = curvePoints(a, -0.5, 3.5, 100)
  expect(points[0]![0]).toBe(-0.5)
  expect(points.at(-1)![0]).toBe(3.5)
  for (const [t, v] of points) expect(Math.min(Math.abs(v - valueAt(a, t)), Math.abs(v - valueAt(a, t - 1e-6)))).toBeLessThan(1e-3)
  // A jump is a straight line up, not a slope between two samples.
  expect(points.filter(([t]) => Math.abs(t - 2) < 1e-3).map(([, v]) => Math.round(v))).toEqual([10, -5])
})
test('easeFrom undoes handles', () => {
  for (const bezier of [[0.65, 0, 0.35, 1], [0.16, 1, 0.3, 1], [0.2, 0.9, 0.1, 1], [0.7, 0, 0.84, 0], [0.34, 1.56, 0.64, 1]] as [number, number, number, number][]) {
    for (const [from, to] of [[3, 40], [40, -7]]) {
      const keys = { keys: [{ t: 0.5, v: from!, ease: { bezier } }, { t: 1.7, v: to!, ease: 'linear' as Ease }] }, h = handles(keys, 0)!, back = easeFrom(keys, 0, h.out, h.in)
      expect((back as { bezier: number[] }).bezier.map((x) => x.toFixed(6))).toEqual(bezier.map((x) => x.toFixed(6)))
    }
  }
})
test('handles stay inside their part of the curve, and level parts keep their easing', () => {
  const keys = { keys: [{ t: 0, v: 0, ease: { bezier: [0.65, 0, 0.35, 1] } as Ease }, { t: 1, v: 10, ease: 'linear' as Ease }] }
  expect(easeFrom(keys, 0, [-3, 5], [9, 20])).toEqual({ bezier: [0, 0.5, 1, 2] })
  const level = { keys: [keys.keys[0]!, { ...keys.keys[1]!, v: 0 }] }
  expect(easeFrom(level, 0, [0.5, 3], [0.6, 4])).toEqual({ bezier: [0.5, 0, 0.6, 1] })
  expect([handles(a, 1), handles(a, 2), handles(a, 3)]).toEqual([null, null, null])
})
