import type { Layer, TextLayer } from '../../src/document/schema.ts'
import { valueAt } from '../../src/engine/animate.ts'
import { type Running, show, startApp } from '../helpers/app.ts'

let a: Running
const layer = async <T extends Layer = TextLayer>(id: string) => (await a.saved()).scenes.flatMap((s) => s.layers).find((l) => l.id === id) as T
const revision = () => a.page.evaluate(() => testing.get().shared!.revision)
const select = (...ids: string[]) => a.page.evaluate((ids) => testing.select(ids), ids)
const field = (label: string) => a.page.getByLabel(label, { exact: true })
const saved = (after: number) => a.page.waitForFunction((n) => testing.get().shared!.revision > n && !testing.get().draft, after)
/** Types into a field and saves with Return. */
async function type(label: string, text: string) {
  const before = await revision()
  await field(label).click()
  await a.page.keyboard.type(text)
  await a.page.keyboard.press('Enter')
  await saved(before)
}
beforeAll(async () => {
  a = await startApp('playful')
  await show(a, 6)
})
afterAll(() => a.close())

test('typing a size saves it, marks it yours and undoes in one step', async () => {
  await select('t4')
  expect(await field('Size').inputValue()).toBe('300')
  await type('Size', '520/2')
  expect([(await layer('t4')).size, (await layer('t4')).yours]).toEqual([260, ['size']])
  await a.page.keyboard.press('Meta+z')
  await a.page.waitForFunction(() => testing.get().shared!.log.at(-1)!.label.startsWith('Undo'))
  expect([(await layer('t4')).size, (await layer('t4')).yours]).toEqual([300, []])
})
test('Escape leaves everything as it was', async () => {
  const before = await revision()
  await field('Size').click()
  await a.page.keyboard.press('ArrowUp')
  expect(await a.page.evaluate(() => (testing.project()!.scenes[2]!.layers.find((l) => l.id === 't4') as { size: unknown }).size)).toBe(301)
  await a.page.keyboard.press('Escape')
  expect([await field('Size').inputValue(), await revision(), await a.page.evaluate(() => testing.get().draft)]).toEqual(['300', before, null])
})
test('dragging a label shows at once and saves once', async () => {
  const before = await revision(), box = (await a.page.locator('label', { hasText: /^Size$/ }).boundingBox())!
  await a.page.mouse.move(box.x + 5, box.y + 5)
  await a.page.mouse.down()
  for (let i = 1; i <= 10; i++) await a.page.mouse.move(box.x + 5 + i * 4, box.y + 5)
  const during = await a.page.evaluate(() => [(testing.project()!.scenes[2]!.layers.find((l) => l.id === 't4') as { size: unknown }).size, testing.get().shared!.revision])
  await a.page.mouse.up()
  await saved(before)
  expect(during).toEqual([340, before])
  expect([(await layer('t4')).size, await revision()]).toEqual([340, before + 1])
})
test('changing an animated value adds a keyframe at the playhead', async () => {
  await a.page.evaluate(() => testing.change([{ op: 'setLayer', layer: 't4', set: { transform: { x: { keys: [{ t: 0, v: 0 }, { t: 2, v: 100 }] } } } }], 'Animate'))
  await show(a, 4.8 + 1)
  await type('Position X', '70')
  const x = (await layer('t4')).transform.x as { keys: { t: number; v: number }[] }
  expect(x.keys.map((k) => [Math.round(k.t * 1000) / 1000, k.v])).toEqual([[0, 0], [1, 70], [2, 100]])
})
test('move settings come from the catalog', async () => {
  expect(await field('Scatter distance').inputValue()).toBe('260 px')
  const wave = (await layer('t4')).moves[1]
  await type('Scatter distance', '400')
  const [first, second] = (await layer('t4')).moves
  expect(first!.params).toEqual({ distance: 400, spin: 120, overlap: 0.8 })
  expect(second).toEqual(wave)
  expect((await layer('t4')).yours).toContain('moves.in.params.distance')
})
test('a broken value is refused in the field with its reason', async () => {
  const before = await revision()
  for (const [text, why] of [['9000', 'between 0 and 5000'], ['abc', 'not a number']] as const) {
    await field('Scatter distance').click()
    await a.page.keyboard.type(text)
    await a.page.keyboard.press('Enter')
    expect(await a.page.innerText('.ins [role=alert]')).toContain(why)
    await a.page.keyboard.press('Escape')
  }
  await field('Size').click()
  await a.page.keyboard.type('90000')
  await a.page.keyboard.press('Enter')
  expect(await a.page.innerText('.ins [role=alert]')).toContain('at most 20000')
  await a.page.keyboard.press('Escape')
  expect([await field('Scatter distance').inputValue(), await revision()]).toEqual(['400 px', before])
})
test('the dot gives a setting back to Claude', async () => {
  const before = await revision()
  await a.page.click('.f:has-text("Scatter distance") .you')
  await saved(before)
  expect((await layer('t4')).yours).not.toContain('moves.in.params.distance')
})
test('several layers show Mixed, and a new value goes to all of them', async () => {
  await select('t4', 'bub')
  expect(await field('Position Y').inputValue()).toBe('Mixed')
  await type('Position Y', '12')
  // The bubble's height is animated, so there it became a keyframe at the playhead.
  expect(await field('Position Y').inputValue()).toBe('12')
  expect([(await layer('t4')).transform.y, valueAt((await layer('bub')).transform.y, 1)]).toEqual([12, 12])
})
test('leaving a field by clicking elsewhere saves it, on the layer it belonged to', async () => {
  await select('t4')
  const before = await revision()
  await field('Size').click()
  await a.page.keyboard.type('222')
  await a.page.click('.stage', { position: { x: 5, y: 5 } })
  await saved(before)
  expect((await layer('t4')).size).toBe(222)
})
test('with nothing selected it shows the scene and the project', async () => {
  await select()
  expect(await field('Length').inputValue()).toBe('2.62 s')
  await type('Camera zoom', '120')
  await type('Project name', 'Mine')
  const p = await a.saved()
  expect([p.scenes[2]!.camera.zoom, p.name]).toEqual([1.2, 'Mine'])
})
test('the layer that lends its shape can be shown too', async () => {
  await select('ball3')
  const before = await revision()
  await a.page.getByRole('combobox', { name: 'Matte', exact: true }).selectOption('t3')
  await saved(before)
  expect((await layer('ball3')).matte).toMatchObject({ layer: 't3', show: false })
  await field('Show the matte too').click()
  await saved(before + 1)
  expect((await layer('ball3')).matte).toMatchObject({ layer: 't3', show: true })
})
test('a missing font is named on its layer', async () => {
  await a.page.evaluate(() => testing.change([{ op: 'setProject', set: { fonts: { Rubik: 'assets/gone.ttf' } } }], 'Break the font'))
  await a.page.waitForFunction(() => testing.get().broken.some((b) => b.layer === 't4'))
  await select('t4')
  expect(await a.page.innerText('.ins .warn')).toMatch(/font "Rubik"/)
})

test('a gradient that moves keeps its keyframes when you change one of its numbers', async () => {
  const keys = (from: unknown, to: unknown) => ({ keys: [{ t: 0, v: from, ease: 'linear' }, { t: 1, v: to, ease: 'linear' }] })
  await a.page.evaluate((fill) => testing.change([{ op: 'setLayer', layer: 't4', set: { fill } }], 'A gradient'), { kind: 'linear', from: keys([0, 0], [0, 1]), to: [1, 1], stops: [{ at: keys(0, 0.5), color: '#ff0000' }, { at: 1, color: '#0000ff' }] })
  await select('t4')
  await type('From X', '50')
  await type('Place of colour 1', '20')
  const { fill } = await layer('t4') as unknown as { fill: { from: { keys: { v: number[] }[] }; stops: { at: { keys: { v: number }[] } }[] } }
  expect(fill.from.keys.length).toBeGreaterThan(1)
  expect(fill.from.keys.some((k) => k.v[0] === 0.5)).toBe(true)
  expect(fill.stops[0]!.at.keys.some((k) => k.v === 0.2)).toBe(true)
})
