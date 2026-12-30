import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { allLayers, type Layer, parseProject, type ParticleLayer, type Project, type ShapeLayer, type TextLayer } from '../../src/document/schema.ts'
import { createProject } from '../../src/document/store.ts'
import { grab, launch, type Running, show } from '../helpers/app.ts'

const rect = (id: string, x: number, y: number, width: number, height: number, color: string, more: object = {}) => ({ type: 'shape', id, name: id, width, height, fill: { kind: 'solid', color }, transform: { x, y }, ...more })
const film: Project = parseProject({
  version: 2, name: 'Look', width: 960, height: 540, fps: 30,
  scenes: [
    { id: 'a', name: 'Fall', duration: 4, background: { kind: 'solid', color: '#101020' }, layers: [
      { type: 'text', id: 'word', name: 'word', text: 'Drop', size: 80, fill: { kind: 'solid', color: '#ffffff' }, transform: { x: 0, y: -150 } },
    ] },
    { id: 'b', name: 'Depth', duration: 2, background: { kind: 'solid', color: '#101020' }, layers: [
      rect('far', 200, 0, 120, 120, '#ffffff', { is3D: true, transform: { x: 200, z: 900 } }), rect('near', -200, 0, 120, 120, '#ffffff', { is3D: true }),
    ] },
    { id: 'c', name: 'Glass', duration: 2, background: { kind: 'solid', color: '#101020' }, layers: [
      ...Array.from({ length: 8 }, (_, i) => rect(`bar${i}`, 0, 0, 30, 540, '#ffcc00', { transform: { x: { keys: [{ t: 0, v: i * 120 - 480 }, { t: 2, v: i * 120 - 360 }] } } })),
      rect('card', 0, 0, 400, 240, '#ffffff30', { radius: 24 }),
    ] },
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
const picture = async (t: number) => (await grab(a, t, 1, 1)).rgba
/** The average light in a part of the frame, counted from its centre. */
async function light(t: number, x0: number, y0: number, x1: number, y1: number) {
  const p = await picture(t)
  let sum = 0
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) sum += p[((y + 270) * 960 + x + 480) * 4]!
  return sum / ((x1 - x0) * (y1 - y0))
}
const greens = (p: Uint8Array) => { let n = 0; for (let i = 0; i < p.length; i += 4) n += +(p[i]! < 30 && p[i + 1]! > 150 && p[i + 2]! < 40); return n }
/** Nothing in the settings is cut off or lies on top of its neighbour. */
const cramped = () => ins().locator('.f > label').evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent))

beforeAll(async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'tweenhand-look-')), 'look')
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

test('add confetti from the library and change its colours', async () => {
  await lib().getByRole('tab', { name: 'Effects' }).click()
  await lib().getByRole('button', { name: 'New layers', exact: true }).click()
  await saving(() => card('Confetti').dblclick())
  expect(await layer<ParticleLayer>('confetti')).toMatchObject({ type: 'particles', mode: 'burst', shape: 'confetti', start: 0, yours: ['*'] })
  expect(greens(await picture(0.5))).toBe(0)
  await saving(async () => { await field('Colour 1').fill('#00ff00'); await a.page.keyboard.press('Enter') })
  expect((await layer<ParticleLayer>('confetti')).colors[0]).toBe('#00ff00')
  expect(greens(await picture(0.5))).toBeGreaterThan(20)
  await saving(() => ins().getByRole('button', { name: 'Remove colour 2' }).click())
  expect((await layer<ParticleLayer>('confetti')).colors).toHaveLength(4)
  expect(await cramped()).toEqual([])
  // Its start area has handles.
  await dragTo(await centre('.ov [data-handle="5"]').catch(() => centre('.ov [data-handle="1"]')), await place(300, 200))
  await expect.poll(async () => (await layer<ParticleLayer>('confetti')).width).toBeGreaterThan(300)
})
test('drop snow on the preview; the Add button gives an adjustment layer that lets clicks through', async () => {
  await lib().getByRole('tab', { name: 'Effects' }).click()
  await lib().getByRole('button', { name: 'New layers', exact: true }).click()
  await card('Snow').scrollIntoViewIfNeeded()
  const b = (await card('Snow').boundingBox())!
  await saving(async () => dragTo([b.x + 20, b.y + 20], await place(50, -100)))
  expect((await layer('snow')).transform).toMatchObject({ x: expect.closeTo(50, -1), y: expect.closeTo(-100, -1) })
  await a.page.evaluate(() => testing.select([]))
  await saving(() => a.page.locator('.tools').getByLabel(/^Add particles/).selectOption('Adjustment layer'))
  expect((await a.saved()).scenes[0]!.layers.at(-1)).toMatchObject({ type: 'adjustment', id: 'adjustment' })
  await a.page.evaluate(() => testing.select([]))
  await show(a, 0)
  await a.page.mouse.click(...(await place(-60, -150)))
  await expect.poll(() => a.page.evaluate(() => testing.get().selection)).toEqual(['word'])
})
test('make a word loose and drag the floor', async () => {
  await select('word')
  await saving(() => field('In physics').selectOption('Loose'))
  const { scenes } = await a.saved()
  expect(scenes[0]!.physics).toMatchObject({ walls: 'floor', floor: null })
  expect((await layer('word')).body).toMatchObject({ type: 'loose', shape: 'box' })
  expect(await light(2, -80, 200, 80, 268)).toBeGreaterThan(40)
  expect(await cramped()).toEqual([])
  await ins().getByRole('button', { name: 'Show the floor and the walls' }).click()
  await saving(async () => dragTo(await centre('.ov [data-force="floor"]'), await place(0, 100)))
  expect((await a.saved()).scenes[0]!.physics!.floor).toBeCloseTo(100, -1)
  expect(await light(2, -80, 200, 80, 268)).toBeLessThan(20)
  expect(await light(2, -80, 40, 80, 98)).toBeGreaterThan(40)
  // Walls and bursts can be dragged too.
  await saving(() => field('Walls').selectOption('Box'))
  await saving(async () => dragTo(await centre('.ov [data-force="left"]'), await place(-300, 0)))
  expect((await a.saved()).scenes[0]!.physics!.left).toBeCloseTo(-300, -1)
  await saving(() => ins().getByRole('button', { name: 'Add a burst' }).click())
  await saving(async () => dragTo(await place(0, 0), await place(100, 50)))
  expect((await a.saved()).scenes[0]!.physics!.bursts).toMatchObject([{ x: expect.closeTo(100, -1), y: expect.closeTo(50, -1), at: 0 }])
  expect(await cramped()).toEqual([])
  await a.page.keyboard.press('Escape')
  await expect.poll(() => a.page.locator('.ov [data-force]').count()).toBe(0)
})
test('convert physics and undo', async () => {
  await select('word')
  await saving(() => field('In physics').selectOption('Loose'))
  const before = await a.saved(), was = await picture(0.4)
  await saving(() => ins().getByRole('button', { name: 'Convert to keyframes' }).click())
  const made = await layer<TextLayer>('word')
  expect(made.body).toBeNull()
  expect((made.transform.y as { keys: unknown[] }).keys.length).toBeGreaterThan(2)
  const now = await picture(0.4)
  expect(now.reduce((s, v, i) => s + Math.abs(v - was[i]!), 0) / now.length).toBeLessThan(0.5)
  await saving(() => a.page.evaluate(() => window.bridge.undo()))
  expect((await a.saved()).scenes).toEqual(before.scenes)
})
test('focus on the selected layer', async () => {
  await show(a, 4.5)
  await select('far')
  await expect.poll(() => a.page.evaluate(() => testing.get().quads.length)).toBeGreaterThan(0)
  await saving(() => ins().getByRole('button', { name: 'Focus the camera here' }).click())
  const { camera } = (await a.saved()).scenes[1]!
  expect(camera.focus).toBeCloseTo(900, -1)
  expect(camera.aperture).toBeGreaterThan(0)
  // The near one is soft now: light falls outside its edge.
  expect(await light(4.5, -136, -40, -132, 40)).toBeGreaterThan(20)
  await a.page.evaluate(() => testing.select([]))
  await saving(async () => { await field('Camera focus').fill('0'); await a.page.keyboard.press('Enter') })
  expect(await light(4.5, -136, -40, -132, 40)).toBeLessThan(18)
})
test('glass on a card over a moving background', async () => {
  await show(a, 6.5)
  await select('card')
  const before = await picture(6.5)
  await saving(() => ins().getByLabel('Add an effect').selectOption('Glass'))
  expect((await layer('card')).effects).toMatchObject([{ effect: 'glass' }])
  const [one, two] = [await picture(6.5), await picture(7.5)], inside = (270 * 960 + 480 - 190) * 4
  const differ = (x: Uint8Array, y: Uint8Array) => { let n = 0; for (let i = inside; i < inside + 380 * 4; i++) n += Math.abs(x[i]! - y[i]!); return n / (380 * 4) }
  expect(differ(before, one)).toBeGreaterThan(5)
  expect(differ(one, two)).toBeGreaterThan(5)
})
