import { applyCommands } from '../../src/document/commands.ts'
import { newProject, type ShapeLayer } from '../../src/document/schema.ts'
import { readSvg, svgCommands } from '../../src/document/svg.ts'
import { mover } from '../../src/engine/skia.ts'
import { testEngine } from '../helpers/image.ts'

const { ck } = await testEngine(), move = mover(ck)
const read = (inside: string, on = '') => readSvg(`<svg xmlns="http://www.w3.org/2000/svg" ${on}>${inside}</svg>`, move)
type Shape = ShapeLayer & { transform: { x: number; y: number; opacity: number } }
const shapes = (r: ReturnType<typeof readSvg>) => r.layers.slice(1) as unknown as Shape[]
/** Left, top, right, bottom on the file's own page. */
const edges = (r: ReturnType<typeof readSvg>, n = 0) => {
  const { transform: { x, y }, width: w, height: h } = shapes(r)[n]! as unknown as { transform: { x: number; y: number }; width: number; height: number }
  return [x - w / 2 + r.width / 2, y - h / 2 + r.height / 2, x + w / 2 + r.width / 2, y + h / 2 + r.height / 2].map((v) => Math.round(v * 1000) / 1000)
}

test('nested transforms and inherited colours', () => {
  const r = read('<g transform="scale(2)" fill="#123456"><g transform="translate(10 0)"><rect id="Dot" width="5" height="5"/></g></g>', 'viewBox="0 0 100 100"')
  expect(edges(r)).toEqual([20, 0, 30, 10])
  expect(shapes(r)[0]).toMatchObject({ name: 'Dot', fill: { kind: 'solid', color: '#123456' } })
})
test('what cannot be read is named', () => {
  expect(read('<text>Hi</text><text>Ho</text><rect width="9" height="9" filter="url(#f)"/><filter id="f"/>').leftOut).toEqual(['text', 'filter'])
})
test.each([
  ['entities', '<!DOCTYPE svg [<!ENTITY a "x">]><svg><rect width="9" height="9"/></svg>', /entities/],
  ['no shapes', '<svg/>', /no shapes/],
  ['not SVG', 'hello', /not an SVG/],
  ['501 shapes', `<svg>${'<rect width="9" height="9"/>'.repeat(501)}</svg>`, /500 shapes/],
  ['3 MB', `<svg>${' '.repeat(3e6)}<rect width="9" height="9"/></svg>`, /2 MB/],
  ['a tag that never ends', '<svg><rect width="9', /damaged/],
  ['a use of itself', '<svg><g id="a"><use href="#a"/><rect width="9" height="9"/></g></svg>', /itself/],
  ['uses that multiply', `<svg>${Array.from({ length: 30 }, (_, i) => `<g id="a${i}">${`<use href="#a${i + 1}"/>`.repeat(10)}</g>`).join('')}</svg>`, /too much/],
  ['endless groups', '<svg>' + '<g>'.repeat(5000) + '<rect width="9" height="9"/>' + '</g>'.repeat(5000) + '</svg>', /too much/],
])('%s: refused with a reason', (_name, text, why) => {
  const from = performance.now()
  expect(() => readSvg(text, move)).toThrow(why)
  expect(performance.now() - from).toBeLessThan(1000)
})
test('links to other files are never opened', () => {
  const r = read('<image href="file:///etc/passwd"/><use href="http://example.com/a.svg#b"/><rect width="9" height="9" fill="url(http://example.com/x#y) red"/>')
  expect(r.leftOut).toEqual(['image', 'link to another file'])
  expect(shapes(r)).toHaveLength(1)
  expect(JSON.stringify(r.layers)).not.toMatch(/http|file:/)
})
test('a file without a size uses the bounds of its shapes', () => {
  expect(read('<circle r="40"/>')).toMatchObject({ width: 80, height: 80 })
})
test('ends and corners of lines stay as drawn', () => {
  const [a, b] = shapes(read('<path d="M0 0H9V9" fill="none" stroke="red"/><path d="M0 0H9" stroke="#000" stroke-linecap="round" stroke-linejoin="bevel" stroke-width="3"/>'))
  expect(a!.stroke).toEqual({ width: 1, color: '#ff0000', cap: 'butt', join: 'miter' })
  expect(b!.stroke).toEqual({ width: 3, color: '#000000', cap: 'round', join: 'bevel' })
})
test('hidden parts and definitions are not drawn', () => {
  expect(shapes(read('<defs><rect id="d" width="5" height="5"/></defs><rect display="none" width="5" height="5"/><g visibility="hidden"><rect width="5" height="5"/></g><rect fill="none" width="5" height="5"/><circle r="4"/>'))).toHaveLength(1)
})
test('a damaged path is left out, the others stay', () => {
  const r = read('<path d="M0 0 L"/><path d="nonsense"/><circle r="4"/>')
  expect(shapes(r)).toHaveLength(1)
})
test('it becomes one group with ids of its own, twice too, and 500 shapes go quickly', () => {
  const p = applyCommands(newProject({ name: 'T', width: 1920, height: 1080, fps: 30 }), [{ op: 'addScene', scene: { id: 's', duration: 2 } }])
  const r = read('<rect width="9" height="9"/>'.repeat(500)), from = performance.now(), once = svgCommands(p, 's', r, 'Logo'), q = applyCommands(p, once.commands), twice = applyCommands(q, svgCommands(q, 's', r, 'Logo').commands)
  expect(performance.now() - from).toBeLessThan(2000)
  const { layers } = twice.scenes[0]!, groups = layers.filter((l) => l.type === 'group')
  expect([layers.length, groups.map((g) => g.name)]).toEqual([1002, ['Logo', 'Logo']])
  expect(layers.filter((l) => l.parent === once.id)).toHaveLength(500)
})
