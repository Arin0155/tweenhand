import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { allLayers, type Layer, parseProject, type Project, type ShapeLayer, type TextLayer } from '../../src/document/schema.ts'
import { createProject } from '../../src/document/store.ts'
import { grab, launch, type Running, show } from '../helpers/app.ts'

const rect = (id: string, x: number, y: number, width: number, height: number, color: string, more: object = {}) => ({ type: 'shape', id, name: id, width, height, fill: { kind: 'solid', color }, transform: { x, y }, ...more })
const BACK = { kind: 'solid', color: '#101020' }
const film: Project = parseProject({
  version: 2, name: 'Motion', width: 960, height: 540, fps: 30,
  scenes: [
    { id: 'a', name: 'Hook', duration: 2, background: BACK, layers: [
      rect('card', -250, 100, 200, 120, '#ffffff'), rect('button', 250, 100, 160, 60, '#2a40ff'),
      { type: 'shape', id: 'arrow', name: 'arrow', width: 20, height: 20, transform: { x: 0, y: 220 }, moves: [{ id: 'cursor', move: 'cursor', at: 0.5 }] },
      { type: 'shape', id: 'line', name: 'line', shape: 'path', path: 'M0 0L200 0L200 60', width: 200, height: 60, fill: null, stroke: { width: 4, color: '#ffffff' }, transform: { x: 0, y: 20 } },
      { type: 'text', id: 'head', name: 'head', text: 'Make it move', size: 60, transform: { x: 0, y: -150 }, moves: [{ id: 'in', move: 'wordCascade', duration: 0.8 }] },
    ] },
    { id: 'b', name: 'Middle', duration: 2, background: BACK, layers: [rect('dot', 0, 0, 100, 100, '#ffcc00')] },
    { id: 'c', name: 'Close', duration: 2, background: BACK },
  ],
})

let a: Running
const layer = async <L extends Layer = ShapeLayer>(id: string) => allLayers(await a.saved()).find((l) => l.id === id) as L
const ins = () => a.page.locator('.ins'), lib = () => a.page.locator('.lib')
const field = (name: string) => ins().getByLabel(name, { exact: true })
const more = (name: string) => ins().getByLabel(`More for ${name}`)
const select = (id: string) => a.page.evaluate((id) => testing.select([id]), id)
const card = (name: string) => lib().locator('.card').filter({ hasText: new RegExp(`^${name}$`) })
async function saving(job: () => Promise<unknown>) {
  const before = await a.page.evaluate(() => testing.get().shared!.revision)
  await job()
  await a.page.waitForFunction((n) => testing.get().shared!.revision > n && !testing.get().draft, before)
}
const place = (x: number, y: number) => a.page.evaluate(([x, y]) => {
  const r = document.querySelector('.frame')!.getBoundingClientRect(), k = r.width / testing.project()!.width
  return [r.x + r.width / 2 + x! * k, r.y + r.height / 2 + y! * k] as const
}, [x, y])
const centre = async (at: string) => { const b = (await a.page.locator(at).first().boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2] as const }
async function dragTo([x, y]: readonly [number, number], [tx, ty]: readonly [number, number]) {
  await a.page.mouse.move(x, y)
  await a.page.mouse.down()
  await a.page.mouse.move(x + 8, y + 4)
  await a.page.mouse.move(tx, ty, { steps: 4 })
  await a.page.mouse.up()
}
async function drop(kind: string, name: string, to: readonly [number, number]) {
  await lib().getByRole('button', { name: kind, exact: true }).click()
  await card(name).scrollIntoViewIfNeeded()
  const b = (await card(name).boundingBox())!
  await saving(() => dragTo([b.x + 20, b.y + 20], to))
}
const pixel = async (t: number, x: number, y: number) => {
  const g = await grab(a, t, 1, 1), i = (Math.round(y + g.height / 2) * g.width + Math.round(x + g.width / 2)) * 4
  return [...g.rgba.slice(i, i + 3)]
}

beforeAll(async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'tweenhand-motion-')), 'motion')
  await createProject(dir, film)
  a = await launch(dir, { width: 1100, height: 700 })
  a.page.setDefaultTimeout(4000)
})
beforeEach(async () => {
  await a.page.evaluate(() => window.bridge.goTo(testing.get().shared!.log[0]!.revision))
  await a.page.evaluate(() => (testing.select([]), testing.set({ message: null, across: false, cut: null })))
  await show(a, 0)
})
afterAll(() => a.close())

test('drop a move on a card, convert it, move a key, undo all of it', async () => {
  const first = await a.saved(), scenes = (p: Project) => JSON.stringify(p.scenes)
  await drop('Layers', 'Fade', await place(-250, 100))
  expect((await layer('card')).moves).toMatchObject([{ move: 'fade', at: 0 }])
  await saving(() => more('Fade').selectOption('Convert to keyframes'))
  const made = await layer('card'), keys = (l: Layer) => (l.transform.opacity as { keys: { t: number }[] }).keys
  expect(made.moves).toEqual([])
  expect(keys(made).length).toBeGreaterThan(1)
  const key = await centre('.line[data-row="card/transform.opacity"] .key:last-child')
  await saving(() => dragTo(key, [key[0] + 60, key[1]]))
  expect(keys(await layer('card')).at(-1)!.t).toBeGreaterThan(keys(made).at(-1)!.t)
  for (let i = 0; i < 3; i++) await saving(() => a.page.evaluate(() => window.bridge.undo()))
  expect(scenes(await a.saved())).toBe(scenes(first))
})
test('set a transition from the library and change its length', async () => {
  await drop('Transitions', 'Push', await centre('.cut[data-cut="a"]'))
  expect((await a.saved()).scenes[0]!.transition).toMatchObject({ type: 'push', duration: 0.6 })
  await expect.poll(() => ins().locator('.ih').textContent()).toMatch(/Hook to Middle/)
  await saving(async () => { await field('Transition length').fill('0.8'); await a.page.keyboard.press('Enter') })
  expect((await a.saved()).scenes[0]!.transition).toMatchObject({ type: 'push', duration: 0.8 })
  await saving(() => field('Kind of transition').selectOption('No transition'))
  expect((await a.saved()).scenes[0]!.transition).toBeNull()
})
test('a match move is given its layers by clicking them', async () => {
  await a.page.locator('.cut[data-cut="a"]').click()
  await saving(() => field('Kind of transition').selectOption('Match move'))
  expect(await ins().locator('.f > label').evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent))).toEqual([])
  await saving(() => ins().getByRole('button', { name: 'Add a pair' }).click())
  await ins().getByRole('button', { name: /Pick .*clicking/ }).first().click()
  await expect.poll(() => a.page.evaluate(() => testing.get().quads.some((q) => q.id === 'button'))).toBe(true)
  await saving(async () => a.page.mouse.click(...(await place(250, 100))))
  expect((await a.saved()).scenes[0]!.transition!.pairs).toEqual([{ from: 'button', to: 'dot' }])
})
test('pick the button for a cursor by clicking it in the preview', async () => {
  await select('arrow')
  await ins().getByRole('button', { name: /Pick .*clicking/ }).click()
  await saving(async () => a.page.mouse.click(...(await place(250, 100))))
  expect((await layer('arrow')).moves[0]!.params.to).toBe('button')
  expect(await a.page.evaluate(() => testing.get().selection)).toEqual(['arrow'])
  expect(await field('Goes to').locator('option:checked').textContent()).toBe('button')
})
test('add a logo across all scenes; it shows in every scene', async () => {
  await a.page.getByRole('button', { name: /^Across all scenes/ }).click()
  await a.page.locator('.tools').getByRole('button', { name: /^Rectangle/ }).click()
  await saving(async () => dragTo(await place(-440, -240), await place(-340, -200)))
  const { overlay, scenes } = await a.saved()
  expect(overlay.layers).toMatchObject([{ type: 'shape', start: 0, end: 6 }])
  expect(scenes.map((s) => s.layers.length)).toEqual([5, 1, 0])
  const [one, three] = [await pixel(1, -390, -220), await pixel(5, -390, -220)]
  expect(one).toEqual(three)
  expect(one).not.toEqual(await pixel(1, 400, -220))
  expect(await a.page.locator('.tl .line.layer').count()).toBe(1)
  // It can be selected in any scene, and the timeline follows what is selected.
  await a.page.evaluate(() => (testing.select(['dot'])))
  await show(a, 5)
  await a.page.mouse.click(...(await place(-390, -220)))
  await expect.poll(() => a.page.evaluate(() => testing.get().selection)).toEqual([overlay.layers[0]!.id])
  expect(await a.page.locator('.tl .line.layer.sel').count()).toBe(1)
})
test('no two settings of a move look the same, and no name is cut off', async () => {
  for (const id of ['arrow', 'head']) {
    await select(id)
    const seen = await ins().locator('.use').first().locator('.f > label').evaluateAll((all) => all.map((e) => [e.textContent, e.scrollWidth <= e.clientWidth]))
    expect(new Set(seen.map(([name]) => name)).size).toBe(seen.length)
    expect(seen.filter(([, whole]) => !whole)).toEqual([])
  }
})
test('edit one letter of a converted headline, then change the words', async () => {
  await select('head')
  await saving(() => more('Word cascade').selectOption('Convert to keyframes'))
  const made = (await layer<TextLayer>('head')).letters
  expect(made).toHaveLength(10)
  await a.page.locator('.line[data-row="head/letters.c2"] .nm').click()
  await expect.poll(() => field('Letter 3, rotation').evaluate((e) => e.getBoundingClientRect().bottom < e.closest('.ins')!.querySelector('footer, .foot')!.getBoundingClientRect().top)).toBe(true)
  await show(a, 1.5)
  await saving(async () => { await field('Letter 3, rotation').fill('20'); await a.page.keyboard.press('Enter') })
  const turned = (await layer<TextLayer>('head')).letters
  expect(turned.filter((x, i) => JSON.stringify(x) !== JSON.stringify(made[i])).map((x) => x.id)).toEqual(['c2'])
  await saving(async () => { await ins().locator('.ta').fill('Make it jump'); await ins().locator('.ta').blur() })
  const next = (await layer<TextLayer>('head')).letters
  expect(next).toHaveLength(10)
  expect(next.slice(0, 6)).toEqual(turned.slice(0, 6))
})
test('a path keyframe is made when the playhead has moved', async () => {
  await select('line')
  await ins().getByRole('button', { name: 'Change the points' }).click()
  await saving(() => ins().getByRole('button', { name: 'Keyframe for Outline' }).click())
  const first = await layer('line')
  await show(a, 1)
  await expect.poll(() => a.page.locator('.ov [data-knot]').count()).toBe(3)
  const from = await centre('.ov .grip[data-knot="0.2"]')
  await saving(() => dragTo(from, [from[0] - 40, from[1] + 30]))
  await a.page.keyboard.press('u')
  const l = await layer('line'), { keys } = l.path as { keys: { t: number; v: string }[] }
  expect(keys.map((k) => k.t)).toEqual([0, 1])
  expect(keys[0]).toEqual((first.path as { keys: unknown[] }).keys[0])
  // The other keyframe looks as before, so nothing around it may move.
  expect(l.transform).toEqual(first.transform)
  expect(await a.page.locator('.line[data-row="line/path"] .key').count()).toBe(2)
})
test('a text follows a path that you draw, where you drew it', async () => {
  await select('head')
  await ins().getByRole('switch', { name: 'Follow a path' }).click()
  await saving(async () => {
    await a.page.mouse.click(...(await place(-200, 0)))
    await a.page.mouse.click(...(await place(200, -100)))
    await a.page.keyboard.press('Enter')
  })
  const l = await layer<TextLayer>('head')
  expect(l.along).toMatchObject({ offset: 0 })
  await expect.poll(async () => {
    const all = await a.page.locator('.ov [data-knot]').count()
    if (all !== 2) return null
    const [x, y] = await centre('.ov .grip[data-knot="0.0"]'), [tx, ty] = await place(-200, 0)
    return Math.hypot(x - tx, y - ty) < 2
  }).toBe(true)
  await saving(() => ins().getByRole('switch', { name: 'Follow a path' }).click())
  expect((await layer<TextLayer>('head')).along).toBeNull()
})
test('a camera move can be added, changed and taken away', async () => {
  await saving(() => a.page.evaluate(() => testing.change([{ op: 'setLayer', layer: 'card', set: { is3D: true } }], '3D')))
  await saving(() => ins().getByLabel('Add a camera move').selectOption('Zoom to a layer'))
  expect((await a.saved()).scenes[0]!.camera.moves).toMatchObject([{ move: 'zoomTo' }])
  await saving(async () => { await field('Zoom to a layer length').fill('0.5'); await a.page.keyboard.press('Enter') })
  expect((await a.saved()).scenes[0]!.camera.moves).toMatchObject([{ move: 'zoomTo', duration: 0.5, params: { to: 'card' } }])
  await ins().locator('.use').hover()
  await saving(() => ins().getByRole('button', { name: 'Remove Zoom to a layer' }).click())
  expect((await a.saved()).scenes[0]!.camera.moves).toEqual([])
})
