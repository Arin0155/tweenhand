import type { Layer, TextLayer } from '../../src/document/schema.ts'
import { type Running, show, startApp } from '../helpers/app.ts'

let a: Running
const T = 4.8 + 1.2
const layers = async () => (await a.saved()).scenes[2]!.layers
const layer = async <T extends Layer = TextLayer>(id: string) => (await layers()).find((l) => l.id === id) as T
const revision = () => a.page.evaluate(() => testing.get().shared!.revision)
const selection = () => a.page.evaluate(() => testing.get().selection)
/** Where a point of the frame is in the window. */
const place = (x: number, y: number) => a.page.evaluate(([x, y]) => {
  const r = document.querySelector('.frame')!.getBoundingClientRect(), k = r.width / testing.project()!.width
  return [r.x + r.width / 2 + x! * k, r.y + r.height / 2 + y! * k, k] as const
}, [x, y])
const quad = (id: string) => a.page.evaluate((id) => testing.get().quads.find((q) => q.id === id)!, id)
const middle = async (id: string) => {
  const c = (await quad(id)).corners
  return [c.reduce((n, p) => n + p[0], 0) / 4, c.reduce((n, p) => n + p[1], 0) / 4] as const
}
const saved = (after: number) => a.page.waitForFunction((n) => testing.get().shared!.revision > n && !testing.get().draft, after)
/** Presses on a point of the frame and drags by screen pixels, in steps. */
async function dragBy(from: readonly [number, number], dx: number, dy: number, hold: string[] = []) {
  const [x, y] = await place(...from)
  for (const k of hold) await a.page.keyboard.down(k)
  await a.page.mouse.move(x, y)
  await a.page.mouse.down()
  for (let i = 1; i <= 8; i++) await a.page.mouse.move(x + (dx * i) / 8, y + (dy * i) / 8)
  await a.page.mouse.up()
  for (const k of hold) await a.page.keyboard.up(k)
}
const click = async (at: readonly [number, number], o = {}) => {
  const [x, y] = await place(...at)
  await a.page.mouse.click(x, y, o)
}
beforeAll(async () => {
  a = await startApp('playful')
  await show(a, T)
})
beforeEach(() => a.page.evaluate(() => testing.select([])))
afterAll(() => a.close())

test('a click takes the group, a double-click goes in, Escape goes back out', async () => {
  const at = await middle('t4')
  await click(at)
  expect(await selection()).toEqual(['bub'])
  await a.page.waitForTimeout(500) // or it would count as a double-click
  await click(at, { clickCount: 2 })
  expect(await selection()).toEqual(['t4'])
  await a.page.keyboard.press('Escape')
  expect(await selection()).toEqual(['bub'])
  await a.page.keyboard.press('Escape')
  expect(await selection()).toEqual([])
})
test('what is selected follows the drag, also under something else, and a click takes what is on top', async () => {
  const at = await middle('t4'), was = (await layer('blob3')).transform.x as number, before = await revision()
  await a.page.evaluate(() => testing.select(['blob3']))
  await dragBy(at, 40, 0, ['Meta'])
  await saved(before)
  expect(await selection()).toEqual(['blob3'])
  expect((await layer('blob3')).transform.x).toBeGreaterThan(was + 20)
  await a.page.evaluate(() => window.bridge.undo())
  await a.page.waitForTimeout(500)
  await click(at)
  expect(await selection()).toEqual(['bub'])
})
test('dragging "talk" moves it with the pointer and saves once', async () => {
  await a.page.evaluate(() => testing.select(['t4']))
  const before = await revision(), from = await middle('t4'), was = await layer('t4'), [, , k] = await place(0, 0)
  await dragBy(from, 60, -30, ['Meta'])
  await saved(before)
  expect(await revision()).toBe(before + 1)
  await show(a, T)
  const to = await middle('t4')
  // The bubble around it is turned a little, so this also shows that the group's own axes play no part.
  expect(Math.hypot(to[0] - from[0] - 60 / k, to[1] - from[1] + 30 / k)).toBeLessThan(1.5)
  expect((await layer('t4')).transform.x).not.toBe(was.transform.x)
  expect((await layer('t4')).yours).toEqual(['transform.x', 'transform.y'])
})
test('Escape during a drag puts it back', async () => {
  await a.page.evaluate(() => testing.select(['t4']))
  const before = await revision(), [x, y] = await place(...(await middle('t4')))
  await a.page.mouse.move(x, y)
  await a.page.mouse.down()
  await a.page.mouse.move(x + 40, y + 40, { steps: 4 })
  await a.page.keyboard.press('Escape')
  await a.page.mouse.move(x + 80, y + 80)
  await a.page.mouse.up()
  expect([await revision(), await a.page.evaluate(() => testing.get().draft), await selection()]).toEqual([before, null, ['t4']])
})
test('⌥-drag copies, and the copy is selected', async () => {
  await click(await middle('t4'))
  const before = await revision(), count = (await layers()).length, was = await layer('bub')
  await dragBy(await middle('t4'), 50, 20, ['Alt'])
  await saved(before)
  const now = await layers(), [copy] = await selection()
  expect(now.length).toBe(count + 4) // the group and its three layers
  expect(copy).not.toBe('bub')
  expect(await layer('bub')).toEqual(was)
  expect(now.filter((l) => l.parent === copy).map((l) => l.name)).toEqual(now.filter((l) => l.parent === 'bub').map((l) => l.name))
  await a.page.keyboard.press('Meta+z')
  await saved(before + 1)
})
test('a corner resizes, the knob turns, and arrow keys nudge', async () => {
  await a.page.evaluate(() => testing.select(['mini0']))
  let before = await revision()
  const corner = (await quad('mini0')).corners[2], group = await layer<Layer>('mini0')
  await dragBy(corner, 30, 20)
  await saved(before)
  expect((await layer<Layer>('mini0')).transform.scaleX).not.toEqual(group.transform.scaleX)
  before = await revision()
  const knob = await a.page.locator('.ov .knob').boundingBox()
  await a.page.mouse.move(knob!.x + knob!.width / 2, knob!.y + knob!.height / 2)
  await a.page.mouse.down()
  await a.page.mouse.move(knob!.x + 60, knob!.y + 20, { steps: 5 })
  await a.page.mouse.up()
  await saved(before)
  expect((await layer<Layer>('mini0')).transform.rotation).not.toEqual(group.transform.rotation)
  await a.page.evaluate(() => testing.select(['t4']))
  before = await revision()
  const x = (await layer('t4')).transform.x as number
  await a.page.keyboard.press('Shift+ArrowRight')
  await saved(before)
  expect(Math.abs(((await layer('t4')).transform.x as number) - x - 10)).toBeLessThan(0.6)
})
test('typing in place changes the words and keeps the moves', async () => {
  await a.page.evaluate(() => testing.select(['t4']))
  const before = await revision(), was = await layer('t4')
  await click(await middle('t4'), { clickCount: 2 })
  await a.page.waitForFunction(() => testing.get().editing === 't4' && testing.get().carets.length === 5)
  await a.page.keyboard.press('Meta+a')
  await a.page.keyboard.type('chat')
  await a.page.waitForFunction(() => (testing.project()!.scenes[2]!.layers.find((l) => l.id === 't4') as { text: string }).text === 'chat')
  await a.page.keyboard.press('Escape')
  await saved(before)
  const now = await layer('t4')
  expect([now.text, now.moves, await revision(), await selection()]).toEqual(['chat', was.moves, before + 1, ['t4']])
  expect(await a.page.evaluate(() => testing.get().editing)).toBe(null)
})
test('dragging over empty space selects what the box touches', async () => {
  await a.page.evaluate(() => testing.change([{ op: 'setLayer', layer: testing.project()!.scenes[2]!.layers[0]!.id, set: { locked: true } }], 'Lock the circle'))
  await dragBy([-940, -530], 390, 190)
  expect((await selection()).length).toBeGreaterThan(0)
  expect(await selection()).not.toContain((await layers())[0]!.id)
})
test('locked and hidden layers cannot be picked', async () => {
  const at = await middle('mini0')
  for (const set of [{ locked: true }, { locked: false, hidden: true }]) {
    await a.page.evaluate((set) => testing.change([{ op: 'setLayer', layer: 'mini0', set }], 'x'), set)
    await show(a, T)
    await a.page.waitForTimeout(500)
    await click(at)
    expect(await selection()).toEqual([])
  }
})
