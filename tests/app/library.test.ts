import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ImageLayer, Layer, TextLayer } from '../../src/document/schema.ts'
import { encodePng } from '../../src/engine/skia.ts'
import { FONT } from '../helpers/image.ts'
import { loadEngine } from '../../src/engine/node.ts'
import { type Running, show, startApp } from '../helpers/app.ts'

let a: Running
const T = 4.8 + 0.5, from = mkdtempSync(join(tmpdir(), 'tweenhand-drop-'))
const layers = async () => (await a.saved()).scenes[2]!.layers
const layer = async <L extends Layer = TextLayer>(id: string) => (await layers()).find((l) => l.id === id) as L
const lib = () => a.page.locator('.lib'), tab = (name: string) => lib().getByRole('tab', { name }).click()
const card = (name: string) => lib().locator('.card').filter({ hasText: new RegExp(`^${name}$`) })
const refusal = () => a.page.locator('.ghost')
async function saving(job: () => Promise<unknown>) {
  const before = await a.page.evaluate(() => testing.get().shared!.revision)
  await job()
  await a.page.waitForFunction((n) => testing.get().shared!.revision > n && !testing.get().draft, before)
}
const place = (x: number, y: number) => a.page.evaluate(([x, y]) => {
  const r = document.querySelector('.frame')!.getBoundingClientRect(), k = r.width / testing.project()!.width
  return [r.x + r.width / 2 + x! * k, r.y + r.height / 2 + y! * k] as const
}, [x, y])
const middle = async (id: string) => {
  const c = await a.page.evaluate((id) => testing.get().quads.find((q) => q.id === id)!.corners, id)
  return place(c.reduce((n, p) => n + p[0], 0) / 4, c.reduce((n, p) => n + p[1], 0) / 4)
}
/** Takes a card to a place in the window, without letting go. */
async function carry(name: string, [x, y]: readonly [number, number]) {
  await card(name).scrollIntoViewIfNeeded()
  const b = (await card(name).boundingBox())!
  await a.page.mouse.move(b.x + 20, b.y + 20)
  await a.page.mouse.down()
  await a.page.mouse.move(b.x + 40, b.y + 30)
  await a.page.mouse.move(x, y, { steps: 3 })
}
/** Lets real files fall on a place in the window, as from the Finder. */
async function dropFiles(files: string[], [x, y]: readonly [number, number]) {
  await a.page.evaluate(() => {
    const i = document.createElement('input')
    Object.assign(i, { type: 'file', multiple: true, id: 'from-finder' })
    document.body.append(i)
  })
  await a.page.setInputFiles('#from-finder', files)
  await a.page.evaluate(([x, y]) => {
    const i = document.querySelector<HTMLInputElement>('#from-finder')!, dataTransfer = new DataTransfer()
    for (const f of i.files!) dataTransfer.items.add(f)
    i.remove()
    document.elementFromPoint(x!, y!)!.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer, clientX: x, clientY: y }))
  }, [x, y])
}

beforeAll(async () => {
  a = await startApp('playful')
  a.page.setDefaultTimeout(4000)
  const pixels = new Uint8Array(200 * 100 * 4).fill(255)
  writeFileSync(join(from, 'my card.png'), encodePng(await loadEngine(), pixels, 200, 100))
  writeFileSync(join(from, 'notes.txt'), 'hello')
})
beforeEach(async () => {
  await a.page.evaluate(() => window.bridge.goTo(testing.get().shared!.log[0]!.revision))
  await a.page.evaluate(() => (testing.select([]), testing.set({ message: null })))
  await show(a, T)
})
afterAll(() => a.close())

test('dragging Wave onto "relay turns" adds it at the playhead', async () => {
  await tab('Moves')
  const count = (await layer('t3')).moves.length
  await carry('Wave', await middle('t3'))
  await expect.poll(() => a.page.locator('.ov .landing').count()).toBe(1)
  await saving(() => a.page.mouse.up())
  const { moves, start } = await layer('t3')
  expect(moves).toHaveLength(count + 1)
  expect(moves.at(-1)).toMatchObject({ move: 'wave', at: expect.closeTo(0.5 - start, 2) })
  expect(await a.page.evaluate(() => testing.get().selection)).toEqual(['t3'])
})
test('a move is refused by a shape, with the reason, and Escape takes a drag back', async () => {
  await tab('Moves')
  const before = await a.page.evaluate(() => testing.get().shared!.revision), ball = a.page.locator('.line[data-row^="ball3"] .tag')
  const b = (await ball.boundingBox())!
  await carry('Wave', [b.x + 60, b.y + 8])
  await expect.poll(() => refusal().textContent()).toMatch(/Ball.*is a shape.*text/)
  await a.page.mouse.up()
  await carry('Wave', await middle('t3'))
  await a.page.keyboard.press('Escape')
  await a.page.mouse.up()
  expect(await refusal().count()).toBe(0)
  await a.page.waitForTimeout(200)
  expect(await a.page.evaluate(() => testing.get().shared!.revision)).toBe(before)
})
test('an effect lands on a row of the timeline, in the settings, and by a double-click', async () => {
  await tab('Effects')
  const b = (await a.page.locator('.line[data-row^="ball3"] .tag').boundingBox())!
  await carry('Glow', [b.x + 60, b.y + 8])
  await saving(() => a.page.mouse.up())
  expect((await layer('ball3')).effects.map((x) => x.effect)).toEqual(['glow'])
  const ins = (await a.page.locator('.ins .body').boundingBox())!
  await carry('Blur', [ins.x + 100, ins.y + 300])
  await saving(() => a.page.mouse.up())
  await saving(() => card('Grain').dblclick())
  expect((await layer('ball3')).effects.map((x) => x.effect)).toEqual(['glow', 'blur', 'grain'])
})
test('searching for bounce finds Physics drop or Scale punch first', async () => {
  await tab('Moves')
  await lib().getByRole('searchbox').fill('bounce')
  expect(await lib().locator('.card').first().textContent()).toMatch(/Physics drop|Scale punch/)
  await lib().getByRole('searchbox').fill('neon')
  await lib().getByRole('button', { name: /1 in Effects/ }).click()
  expect(await lib().locator('.card').allTextContents()).toEqual(['Glow'])
  await lib().getByRole('searchbox').fill('')
})
test('a sample shows a real frame, and plays under the pointer', async () => {
  await tab('Moves')
  const picture = () => card('Masked line reveal').locator('canvas').evaluate((c: HTMLCanvasElement) => {
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
    return [c.width, c.height, d.reduce((n, v, i) => (n * 31 + v * (i % 7)) % 1e9, 7), new Set(d).size] as const
  })
  await card('Masked line reveal').scrollIntoViewIfNeeded()
  await expect.poll(async () => (await picture())[3]).toBeGreaterThan(3)
  const [w, h, first] = await picture()
  expect([w, h]).toEqual([240, 112])
  await card('Masked line reveal').hover()
  await expect.poll(async () => (await picture())[2]).not.toBe(first)
  await a.page.mouse.move(700, 300)
  await expect.poll(async () => (await picture())[2]).toBe(first)
})
test('a dropped picture becomes a layer, a dropped font can be chosen', async () => {
  const at = await place(-500, 300)
  await saving(() => dropFiles([join(from, 'my card.png'), FONT], at))
  const all = await layers(), l = all.at(-1) as ImageLayer
  expect(l).toMatchObject({ type: 'image', asset: 'assets/my-card.png', width: 200, height: 100, yours: ['*'], transform: { x: expect.closeTo(-500, -1), y: expect.closeTo(300, -1) } })
  expect((await a.saved()).fonts).toMatchObject({ Rubik: expect.any(String), Arimo: 'assets/Arimo-VariableFont_wght.ttf' })
  await a.page.evaluate(() => testing.select(['t3']))
  expect(await a.page.locator('.ins').getByLabel('Font', { exact: true }).locator('option').allTextContents()).toContain('Arimo')
  await tab('Files')
  await expect.poll(() => card('my-card.png').count()).toBe(1)
  await saving(async () => (await carry('my-card.png', at), a.page.mouse.up()))
  expect((await layers()).filter((l) => l.type === 'image')).toHaveLength(2)
})
test('other files are refused by name, and the rest still come in', async () => {
  await saving(() => dropFiles([join(from, 'notes.txt'), join(from, 'my card.png')], [700, 300]))
  await expect.poll(() => a.page.locator('.message').textContent()).toMatch(/notes\.txt.*png, .*otf/)
  expect((await layers()).at(-1)!.type).toBe('image')
})
test('the Picture button asks for a file and puts it in the middle', async () => {
  const asked = a.page.waitForEvent('filechooser')
  await a.page.locator('.tools').getByRole('button', { name: 'Picture' }).click()
  await saving(async () => (await asked).setFiles(join(from, 'my card.png')))
  expect((await layers()).at(-1)).toMatchObject({ type: 'image', transform: { x: 0, y: 0 } })
})
test('a broken effect is listed with its error', async () => {
  mkdirSync(join(a.dir, 'effects'), { recursive: true })
  writeFileSync(join(a.dir, 'effects/warp.sksl'), 'half4 main(float2 p) { return nonsense; }')
  writeFileSync(join(a.dir, 'effects/warp.json'), JSON.stringify({ name: 'Warp', description: 'Bends it.', tags: [], params: [] }))
  await tab('Effects')
  const bad = lib().locator('.broken')
  await expect.poll(() => bad.textContent()).toMatch(/warp.*nonsense/s)
  const before = await a.page.evaluate(() => testing.get().shared!.revision), b = (await bad.boundingBox())!
  await a.page.mouse.move(b.x + 20, b.y + 10)
  await a.page.mouse.down()
  await a.page.mouse.move(...(await middle('t3')), { steps: 3 })
  expect(await refusal().count()).toBe(0)
  await a.page.mouse.up()
  expect(await a.page.evaluate(() => testing.get().shared!.revision)).toBe(before)
})
