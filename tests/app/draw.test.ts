import type { Layer, ShapeLayer } from '../../src/document/schema.ts'
import { loadEngine } from '../../src/engine/node.ts'
import { reviewProject } from '../../src/claude/check.ts'
import { meanDiff } from '../helpers/image.ts'
import { grab, type Running, show, startApp } from '../helpers/app.ts'

let a: Running
const T = 4.8 + 1
type Pt = readonly [number, number]
const layers = async () => (await a.saved()).scenes[2]!.layers
const layer = async <L extends Layer = Layer>(id: string) => (await layers()).find((l) => l.id === id) as L
const selected = () => a.page.evaluate(() => testing.get().selection)
const place = (x: number, y: number) => a.page.evaluate(([x, y]) => {
  const r = document.querySelector('.frame')!.getBoundingClientRect(), k = r.width / testing.project()!.width
  return [r.x + r.width / 2 + x! * k, r.y + r.height / 2 + y! * k] as const
}, [x, y])
async function saving(job: () => Promise<unknown>) {
  const before = await a.page.evaluate(() => testing.get().shared!.revision)
  await job()
  await a.page.waitForFunction((n) => testing.get().shared!.revision > n && !testing.get().draft, before)
}
/** Presses on a point of the frame and lets go on another one. */
async function pull(from: Pt, to: Pt = from, hold: string[] = []) {
  const [x0, y0] = await place(...from), [x1, y1] = await place(...to)
  for (const k of hold) await a.page.keyboard.down(k)
  await a.page.mouse.move(x0, y0)
  await a.page.mouse.down()
  if (from !== to) for (let i = 1; i <= 5; i++) await a.page.mouse.move(x0 + ((x1 - x0) * i) / 5, y0 + ((y1 - y0) * i) / 5)
  await a.page.mouse.up()
  for (const k of hold) await a.page.keyboard.up(k)
}
const tool = (name: string) => a.page.locator('.tools').getByRole('button', { name }).click()
const knots = () => a.page.locator('.ov [data-knot]')

beforeAll(async () => {
  a = await startApp('playful')
  a.page.setDefaultTimeout(3000)
})
beforeEach(async () => {
  await a.page.evaluate(() => window.bridge.goTo(testing.get().shared!.log[0]!.revision))
  await a.page.evaluate(() => testing.select([]))
  await show(a, T)
})
afterAll(() => a.close())

test('drawing a rectangle adds one layer, marked yours', async () => {
  const before = (await layers()).length
  await tool('Rectangle')
  await saving(() => pull([-700, 200], [-400, 400], ['Meta']))
  const all = await layers(), [id] = await selected(), l = await layer<ShapeLayer>(id!)
  expect(all).toHaveLength(before + 1)
  expect(all.at(-1)!.id).toBe(id)
  expect(l).toMatchObject({ type: 'shape', shape: 'rect', yours: ['*'], width: expect.closeTo(300, -1), height: expect.closeTo(200, -1) })
  expect([l.transform.x, l.transform.y]).toEqual([expect.closeTo(-550, -1), expect.closeTo(300, -1)])
  expect(await a.page.evaluate(() => testing.get().tool)).toBe('select')
})
test('⇧ draws a circle, in front of what is selected and in its group', async () => {
  await a.page.evaluate(() => testing.select(['bubble']))
  await tool('Ellipse')
  await saving(() => pull([-100, -50], [40, 20], ['Shift', 'Meta']))
  const all = await layers(), [id] = await selected(), l = await layer<ShapeLayer>(id!), order = all.map((l) => l.id)
  expect(l).toMatchObject({ shape: 'ellipse', parent: 'bub' })
  expect(l.width).toBe(l.height)
  expect(order.indexOf(id!)).toBe(order.indexOf('bubble') + 1)
})
test('a click with the text tool starts a text that you can type at once', async () => {
  await a.page.keyboard.press('Meta+t')
  await saving(() => pull([-600, 350]))
  await saving(async () => (await a.page.keyboard.type('hey'), await a.page.keyboard.press('Escape')))
  const l = await layer((await selected())[0]!)
  expect(l).toMatchObject({ type: 'text', text: 'hey', font: Object.keys((await a.saved()).fonts)[0] })
})
test('the pen makes a closed path that check accepts', async () => {
  await a.page.keyboard.press('g')
  await pull([-800, 100])
  await pull([-600, 100], [-560, 160])
  await pull([-600, 350])
  await saving(() => pull([-800, 100]))
  const l = await layer<ShapeLayer>((await selected())[0]!)
  expect(l).toMatchObject({ shape: 'path', stroke: null })
  expect(l.path).toMatch(/^M.*C.*Z$/)
  expect((await reviewProject(await loadEngine(), a.dir, await a.saved())).filter((x) => x.layer === l.id && x.rule === 'path')).toEqual([])
  await expect.poll(() => knots().count()).toBe(3) // and its points are there to change
})
test('Return ends an open line, Escape throws it away', async () => {
  const before = (await layers()).length
  await a.page.keyboard.press('g')
  await pull([-800, 100])
  await pull([-600, 200])
  await a.page.keyboard.press('Escape')
  expect(await layers()).toHaveLength(before)
  await a.page.keyboard.press('g')
  await pull([-800, 100])
  await pull([-600, 200])
  await saving(() => a.page.keyboard.press('Enter'))
  expect(await layer((await selected())[0]!)).toMatchObject({ shape: 'path', fill: null, stroke: { width: expect.any(Number) } })
})
test('drawing a mask on "talk" hides what is outside it', async () => {
  await a.page.evaluate(() => testing.select(['t4']))
  const whole = await grab(a, T, 0.25, 1), q = await a.page.evaluate(() => testing.get().quads.find((q) => q.id === 't4')!)
  const [x0, x1] = [Math.min(...q.corners.map((c) => c[0])) - 60, Math.max(...q.corners.map((c) => c[0])) + 60], [y0, y1] = [Math.min(...q.corners.map((c) => c[1])) - 60, Math.max(...q.corners.map((c) => c[1])) + 60], half = (x0 + x1) / 2
  await tool('Mask')
  await saving(() => pull([x0, y0], [half, y1], ['Meta']))
  expect((await layer('t4')).masks).toHaveLength(1)
  const now = await grab(a, T, 0.25, 1), hidden = await a.page.evaluate(() => { const p = structuredClone(testing.project()!); const l = p.scenes[2]!.layers.find((l) => l.id === 't4')!; l.hidden = true; return p }), without = await grab(a, T, 0.25, 1, hidden)
  /** The part of a picture between two places of the frame. */
  const part = (g: { width: number; height: number; rgba: Uint8Array }, from: number, to: number) => {
    const row = (y: number) => [...g.rgba.subarray((y * g.width + Math.round((from + 960) / 4)) * 4, (y * g.width + Math.round((to + 960) / 4)) * 4)]
    return Uint8Array.from(Array.from({ length: g.height }, (_, y) => row(y)).flat())
  }
  expect(meanDiff(part(now, x0, half - 12), part(whole, x0, half - 12))).toBeLessThan(0.3)
  expect(meanDiff(part(now, half + 12, x1), part(without, half + 12, x1))).toBeLessThan(0.3)
  expect(meanDiff(part(whole, half + 12, x1), part(without, half + 12, x1))).toBeGreaterThan(5)
  await expect.poll(() => knots().count()).toBe(4)
  await a.page.locator('.ins').getByLabel(/^Mask feather$/).fill('40')
  await saving(() => a.page.keyboard.press('Enter'))
  expect((await layer('t4')).masks[0]!.feather).toBe(40)
})
test('moving one point leaves the others where they were on screen', async () => {
  await a.page.evaluate(() => testing.select(['tail']))
  const quad = await a.page.evaluate(() => testing.get().quads.find((q) => q.id === 'tail')!), at = [quad.corners.reduce((n, c) => n + c[0], 0) / 4, quad.corners.reduce((n, c) => n + c[1], 0) / 4] as const
  await a.page.locator('.ins').getByRole('button', { name: 'Change the points' }).click()
  await expect.poll(() => knots().count()).toBeGreaterThan(2)
  const spots = async () => Promise.all(Array.from({ length: await knots().count() }, async (_, i) => { const b = (await knots().nth(i).boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2] as const }))
  const before = await spots(), far = before.reduce((n, p, i) => (p[1] > before[n]![1] ? i : n), 0), [x, y] = before[far]!
  await saving(async () => {
    await a.page.mouse.move(x, y)
    await a.page.mouse.down()
    for (let i = 1; i <= 5; i++) await a.page.mouse.move(x - 14 * i, y + 5 * i)
    await a.page.mouse.up()
  })
  await a.page.waitForTimeout(300)
  const after = await spots()
  after.forEach((p, i) => {
    const want = i === far ? [x - 70, y + 25] : before[i]!
    expect(Math.hypot(p[0] - want[0]!, p[1] - want[1]!), `point ${i}`).toBeLessThan(0.8)
  })
  const l = await layer<ShapeLayer>('tail')
  expect((await reviewProject(await loadEngine(), a.dir, await a.saved())).filter((x) => x.layer === l.id && x.rule === 'path')).toEqual([])
  expect(at).toHaveLength(2)
  // Undo brings the old points back, and ⌫ takes the chosen one away instead of the layer.
  await saving(() => a.page.keyboard.press('Meta+z'))
  await expect.poll(async () => Math.round((await spots())[far]![0])).toBe(Math.round(x))
  const [x2, y2] = (await spots())[0]!, count = before.length
  await a.page.mouse.click(x2, y2)
  if (count > 3) {
    await saving(() => a.page.keyboard.press('Backspace'))
    await expect.poll(() => knots().count()).toBe(count - 1)
  }
  expect(await layer('tail')).toBeDefined()
})
test('space and the hand move the picture, and a short press still plays', async () => {
  const pan = () => a.page.evaluate(() => testing.get().pan)
  await a.page.keyboard.down('Space')
  await pull([0, 0], [100, 50])
  await a.page.keyboard.up('Space')
  const [x, y] = await pan()
  expect(x).toBeGreaterThan(10)
  expect(y).toBeGreaterThan(5)
  expect(await a.page.evaluate(() => [testing.get().playing, testing.get().selection])).toEqual([false, []])
  await a.page.keyboard.press('Space')
  expect(await a.page.evaluate(() => testing.get().playing)).toBe(true)
  await a.page.keyboard.press('Space')
  expect(await a.page.evaluate(() => testing.get().playing)).toBe(false)
  await a.page.keyboard.press('Meta+0')
})
