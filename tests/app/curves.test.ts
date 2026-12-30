import { EASES } from '../../src/catalog/params.ts'
import type { Anim, Ease } from '../../src/document/schema.ts'
import { type Running, show, startApp } from '../helpers/app.ts'

let a: Running
const START = 4.8
type Keys = { keys: { t: number; v: number; ease: Ease }[] }
const layer = async (id: string) => (await a.saved()).scenes[2]!.layers.find((l) => l.id === id)!
const keys = async (id: string, path: 'x' | 'y' | 'rotation' | 'scaleX') => ((await layer(id)).transform[path] as Anim<number> as Keys).keys
const rows = () => a.page.evaluate(() => [...document.querySelectorAll('.tl [data-row]')].map((r) => (r as HTMLElement).dataset.row!).filter((r) => r.startsWith('bub/')))
const press = (k: string) => a.page.keyboard.press(k)
async function saving(job: () => Promise<unknown>) {
  const before = await a.page.evaluate(() => testing.get().shared!.revision)
  await job()
  await a.page.waitForFunction((n) => testing.get().shared!.revision > n && !testing.get().draft, before)
}
async function drag(what: ReturnType<Running['page']['locator']>, dx: number, dy: number) {
  const b = (await what.boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2
  await a.page.mouse.move(x, y)
  await a.page.mouse.down()
  for (let i = 1; i <= 5; i++) await a.page.mouse.move(x + (dx * i) / 5, y + (dy * i) / 5)
  await a.page.mouse.up()
}
/** Shows the curves of the talk bubble, with its rotation in front. */
async function openCurves() {
  await a.page.getByRole('tab', { name: 'Curves' }).click()
  await a.page.locator('.tl [data-row="bub/transform.rotation"] .tag').click()
}
beforeAll(async () => {
  a = await startApp('playful')
  a.page.setDefaultTimeout(3000)
})
beforeEach(async () => {
  await a.page.evaluate(() => window.bridge.goTo(testing.get().shared!.log[0]!.revision))
  await show(a, START + 0.86)
  await a.page.getByRole('tab', { name: 'Timeline' }).click()
  await a.page.evaluate(() => (testing.set({ open: new Set(), only: new Map() }), testing.select(['bub'])))
})
afterAll(() => a.close())

test('P S R T and U show the right rows', async () => {
  await press('p')
  await expect.poll(rows).toEqual(['bub/transform.x', 'bub/transform.y'])
  await press('Shift+R')
  await expect.poll(rows).toEqual(['bub/transform.x', 'bub/transform.y', 'bub/transform.rotation'])
  await press('t')
  await expect.poll(rows).toEqual(['bub/transform.opacity'])
  await press('s')
  await expect.poll(rows).toEqual(['bub/transform.scaleX', 'bub/transform.scaleY'])
  await press('u')
  await expect.poll(rows).toEqual(['bub/transform.y', 'bub/transform.scaleX', 'bub/transform.scaleY', 'bub/transform.rotation'])
  await press('u')
  await expect.poll(rows).toEqual([])
})
test('a row can add a keyframe at the playhead', async () => {
  await press('t')
  await saving(() => a.page.locator('.tl [data-row="bub/transform.opacity"]').getByRole('button', { name: 'Keyframe for Opacity' }).click())
  expect((await layer('bub')).transform.opacity).toMatchObject({ keys: [{ t: expect.closeTo(0.86, 1), v: 1 }] })
})
test('dragging a handle changes the easing and nothing else', async () => {
  await openCurves()
  const before = await layer('bub')
  await saving(() => drag(a.page.locator('.graph .grip.out').first(), 25, 0))
  const now = await layer('bub'), changed = (now.transform.rotation as Keys).keys, old = (before.transform.rotation as Keys).keys
  expect(changed.map(({ t, v }) => [t, v])).toEqual(old.map(({ t, v }) => [t, v]))
  expect(changed.filter((k, i) => JSON.stringify(k.ease) !== JSON.stringify(old[i]!.ease))).toHaveLength(1)
  expect({ ...now, yours: [], transform: { ...now.transform, rotation: 0 } }).toEqual({ ...before, yours: [], transform: { ...before.transform, rotation: 0 } })
})
test('a keyframe can be dragged in time and value', async () => {
  await openCurves()
  const old = await keys('bub', 'rotation')
  await saving(() => drag(a.page.locator('.graph .gk.hot').nth(1), 20, -30))
  const now = await keys('bub', 'rotation')
  expect(now).toHaveLength(old.length)
  expect(now[1]!.t).toBeGreaterThan(old[1]!.t)
  expect(now[1]!.v).toBeGreaterThan(old[1]!.v)
  expect([now[0], now[2]]).toEqual([old[0], old[2]])
})
test('choosing bouncy writes the spring', async () => {
  await openCurves()
  await a.page.locator('.graph .gk.hot').nth(1).click()
  await saving(() => a.page.locator('.ins').getByRole('button', { name: 'Bouncy' }).click())
  expect((await keys('bub', 'rotation'))[1]!.ease).toEqual(EASES.bouncy)
  const stiffness = a.page.getByLabel('Stiffness')
  await stiffness.fill('200')
  await saving(() => stiffness.press('Enter'))
  expect((await keys('bub', 'rotation'))[1]!.ease).toEqual({ spring: { stiffness: 200, damping: 15, mass: 1 } })
})
test('keys pasted at the playhead keep their distances', async () => {
  await openCurves()
  const all = a.page.locator('.graph .gk.hot'), old = await keys('bub', 'rotation')
  await all.nth(0).click()
  await all.nth(1).click({ modifiers: ['Shift'] })
  await press('Meta+c')
  await show(a, START + 1.1)
  await saving(() => press('Meta+v'))
  const now = await keys('bub', 'rotation'), added = now.filter((k) => !old.some((o) => Math.abs(o.t - k.t) < 0.005))
  expect(added.map((k) => k.v)).toEqual([old[0]!.v, old[1]!.v])
  expect(added[0]!.t).toBeCloseTo(1.1, 2)
  expect(added[1]!.t - added[0]!.t).toBeCloseTo(old[1]!.t - old[0]!.t, 5)
  await saving(() => press('Backspace')) // the pasted ones are selected
  expect((await keys('bub', 'rotation')).length).toBe(now.length - 2)
  expect((await layer('bub')).id).toBe('bub')
})
test('a box over the timeline picks keyframes, and they move together', async () => {
  await press('u')
  const from = await a.page.locator('.tl [data-row="bub/transform.scaleX"] .key').first().boundingBox(), to = await a.page.locator('.tl [data-row="bub/transform.scaleY"] .key').first().boundingBox()
  await a.page.mouse.move(from!.x - 12, from!.y - 4)
  await a.page.mouse.down()
  await a.page.mouse.move(from!.x + 5, from!.y + 5)
  await a.page.mouse.move(to!.x + 14, to!.y + 9)
  await a.page.mouse.up()
  expect(await a.page.evaluate(() => testing.get().picked.map((k) => k.path))).toEqual(['transform.scaleX', 'transform.scaleY'])
  const old = await keys('bub', 'scaleX')
  await saving(() => drag(a.page.locator('.tl [data-row="bub/transform.scaleY"] .key').first(), 30, 0))
  expect((await keys('bub', 'scaleX'))[0]!.t).toBeGreaterThan(old[0]!.t)
})
