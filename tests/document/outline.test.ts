import { bounds, fitBox, fromCmds, mapOutline, toPath } from '../../src/document/outline.ts'
import { parseProject } from '../../src/document/schema.ts'
import { loadEngine } from '../../src/engine/node.ts'
import { renderFrame } from '../../src/engine/render.ts'
import { reviewProject } from '../../src/claude/check.ts'
import { maxDiff, meanDiff } from '../helpers/image.ts'

const e = await loadEngine()
const cmds = (path: string) => e.ck.Path.MakeFromSVGString(path)!.toCmds()
const PATHS = {
  lines: 'M10 10H190V120L100 180L10 120Z',
  curves: 'M20 100C20 20 180 20 180 100S20 180 20 100Z',
  quads: 'M20 100Q100 -40 180 100T190 150L20 190Z',
  arcs: 'M100 20A80 60 30 0 1 180 100A40 40 0 1 1 60 160Z',
  'two parts': 'M20 20H180V180H20ZM60 60V140H140V60Z',
  'an open line': 'M20 20L100 60C120 80 140 20 180 180',
}
const project = (path: string, more = {}) => parseProject({ version: 2, name: 'T', width: 200, height: 200, fps: 30, scenes: [{ id: 's', duration: 1, layers: [
  { type: 'shape', id: 'a', name: 'a', shape: 'path', path, width: 200, height: 200, stroke: { width: 3, color: '#ff0000' }, ...more },
] }] })
const picture = (p: ReturnType<typeof project>) => renderFrame(e, '/', p, 0)

test('an SVG path survives fromCmds and toPath', () => {
  for (const [name, path] of Object.entries(PATHS)) {
    const again = toPath(fromCmds(cmds(path)))
    expect(meanDiff(picture(project(again)), picture(project(path))), name).toBeLessThan(1)
    expect(toPath(fromCmds(cmds(again))), name).toBe(again)
  }
  expect(fromCmds(cmds(PATHS.lines))[0]!.knots).toHaveLength(5)
  expect(fromCmds(cmds(PATHS['two parts'])).map((x) => [x.knots.length, x.closed])).toEqual([[4, true], [4, true]])
  expect(fromCmds(cmds(PATHS['an open line']))[0]!.closed).toBe(false)
})
test('a closed curve that ends where it began has one point there', () => {
  const [part] = fromCmds(cmds(PATHS.curves))
  expect(part!.knots).toHaveLength(2)
  expect(part!.knots[0]!.in).not.toEqual([0, 0])
})
test('fitBox satisfies the path check', async () => {
  const far = mapOutline(fromCmds(cmds(PATHS.curves)), ([x, y]) => [x * 1.5 - 340, y + 75]), fit = fitBox(far), box = bounds(fit.outline)
  expect(box[0]).toBeCloseTo(0, 2)
  expect(box[1]).toBeCloseTo(0, 2)
  expect([box[2], box[3]]).toEqual([expect.closeTo(fit.width, 1), expect.closeTo(fit.height, 1)])
  const p = project(toPath(fit.outline), { width: fit.width, height: fit.height })
  expect((await reviewProject(e, '/', p)).filter((x) => x.rule === 'path')).toEqual([])
  // Its place says where it was: drawn there, it is the same picture.
  const at = (x: number, y: number, w: number, h: number) => ({ transform: { x: x + w / 2 - 100, y: y + h / 2 - 100 }, width: w, height: h })
  const [l, t, r, b] = bounds(fromCmds(cmds(PATHS.curves))), own = fitBox(fromCmds(cmds(PATHS.curves)))
  expect([own.x, own.y, own.width, own.height]).toEqual([l, t, r - l, b - t].map((v) => expect.closeTo(v, 2)))
  expect(maxDiff(picture(project(toPath(own.outline), at(own.x, own.y, own.width, own.height))), picture(project(PATHS.curves)))).toBeLessThan(30)
})
test('bounds follow the curve, not its handles', () => {
  expect(bounds(fromCmds(cmds('M0 0C0 100 100 100 100 0Z'))).map((v) => Math.round(v))).toEqual([0, 0, 100, 75])
})
