import { mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Anim, Project, ShapeLayer, TextLayer } from '../../src/document/schema.ts'
import { copyClip, launch, type Running } from '../helpers/app.ts'

let a: Running
const press = (k: string) => a.page.keyboard.press(k)
const tile = (n: number) => a.page.locator('.film .sc').nth(n)
const centre = async (l: ReturnType<Running['page']['locator']>) => { const b = (await l.boundingBox())!; return [b.x + b.width / 2, b.y + b.height / 2] as const }
async function saving(job: () => Promise<unknown>) {
  const before = await a.page.evaluate(() => testing.get().shared!.revision)
  await job()
  await a.page.waitForFunction((n) => testing.get().shared!.revision > n && !testing.get().draft, before)
}
async function pull([x, y]: readonly [number, number], to: readonly [number, number]) {
  await a.page.mouse.move(x, y)
  await a.page.mouse.down()
  for (let i = 1; i <= 6; i++) await a.page.mouse.move(x + ((to[0] - x) * i) / 6, y + ((to[1] - y) * i) / 6)
  await a.page.mouse.up()
}
/** Scrolls the timeline with the wheel until the row is there, and clicks on its name. */
async function clickRow(id: string) {
  const tl = (await a.page.locator('.tl').boundingBox())!, tag = a.page.locator(`.tl [data-row="${id}"] .tag`)
  await a.page.mouse.move(tl.x + 100, tl.y + tl.height / 2)
  await a.page.mouse.wheel(0, -5000)
  for (let i = 0; i < 40; i++) {
    await a.page.waitForTimeout(60)
    const b = await tag.boundingBox({ timeout: 50 }).catch(() => null)
    if (b && b.y > tl.y + 26 && b.y + b.height < tl.y + tl.height - 20) break
    await a.page.mouse.wheel(0, 60)
  }
  await tag.click()
}
async function openScene(n: number) {
  await tile(n).click()
  await a.page.waitForTimeout(250)
}
/** Clicks on the ruler, so many seconds into the scene. */
async function goTo(t: number) {
  const b = (await a.page.locator('.ruler').boundingBox())!, px = Number(await a.page.locator('.tl').getAttribute('data-px'))
  await a.page.mouse.click(b.x + 14 + t * px, b.y + 8)
  await a.page.waitForTimeout(250)
}
/** Where a layer is in the window. */
const onScreen = (id: string) => a.page.evaluate((id) => {
  const r = document.querySelector('.frame')!.getBoundingClientRect(), k = r.width / testing.project()!.width, c = testing.get().quads.find((q) => q.id === id)!.corners
  return [r.x + r.width / 2 + (c.reduce((n, p) => n + p[0], 0) / 4) * k, r.y + r.height / 2 + (c.reduce((n, p) => n + p[1], 0) / 4) * k] as const
}, id)
afterAll(() => void a.app.process().kill('SIGKILL'))

test('a whole edit with only the mouse and the keys, there and back', async () => {
  const dir = copyClip('playful'), file = join(dir, 'project.json'), folder = realpathSync(mkdtempSync(join(tmpdir(), 'tweenhand-out-')))
  // Fewer pictures a second, so that the export at the end is short.
  writeFileSync(file, JSON.stringify({ ...(JSON.parse(readFileSync(file, 'utf8')) as Project), fps: 24 }))
  a = await launch(dir)
  a.page.setDefaultTimeout(5000)
  const original = await a.saved(), of = (p: Project, scene: string, id: string) => p.scenes.find((s) => s.id === scene)!.layers.find((l) => l.id === id)!

  // Other words, and larger.
  await openScene(2)
  await goTo(1)
  const talk = await onScreen('t4')
  await a.page.mouse.dblclick(...talk)
  await a.page.waitForTimeout(500)
  await a.page.mouse.dblclick(...talk)
  await press('Meta+a')
  await a.page.keyboard.type('chat')
  await saving(() => press('Escape'))
  const grip = await centre(a.page.locator('[data-handle="2"]')), middle = await onScreen('t4')
  await saving(() => pull(grip, [grip[0] + (grip[0] - middle[0]) * 0.3, grip[1] + (grip[1] - middle[1]) * 0.3]))

  // The ball's last bounce takes longer.
  await clickRow('ball3')
  await a.page.getByRole('tab', { name: 'Curves' }).click()
  await press('p')
  await clickRow('ball3/transform.y')
  const last = await centre(a.page.locator('.graph .gk.hot').last())
  await saving(() => pull(last, [last[0] + 50, last[1]]))
  await a.page.getByRole('tab', { name: 'Timeline' }).click()

  // The second scene comes first.
  const first = (await tile(0).boundingBox())!
  await saving(async () => pull(await centre(tile(1)), [first.x + 4, first.y + 10]))

  // Another first move for “relay”, from the library.
  await openScene(3)
  await clickRow('t7')
  const drop = a.page.locator('.use').filter({ hasText: 'Physics drop' }).first()
  await drop.hover()
  await saving(() => drop.getByRole('button', { name: 'Remove Physics drop' }).click())
  await a.page.waitForTimeout(250)
  const card = await centre(a.page.locator('.card').filter({ hasText: 'Scale punch' }))
  await saving(async () => pull(card, await onScreen('t7')))

  const check = async () => {
    const p = await a.saved(), t4 = of(p, 'p3', 't4') as TextLayer, ball = of(p, 'p3', 'ball3') as ShapeLayer, y = (l: ShapeLayer) => (l.transform.y as Extract<Anim<number>, { keys: unknown }>).keys.at(-1)!.t
    expect(t4.text).toBe('chat')
    expect([t4.transform.scaleX, t4.transform.scaleY]).toEqual([expect.closeTo(1.15, 2), expect.closeTo(1.15, 2)]) // the opposite corner stays where it is
    expect(y(ball)).toBeGreaterThan(y(of(original, 'p3', 'ball3') as ShapeLayer) + 0.02)
    expect(p.scenes.map((s) => s.id)).toEqual(['p2', 'p1', 'p3', 'p4'])
    expect(of(p, 'p4', 't7').moves.map((m) => [m.move, m.at])).toEqual([['wave', of(original, 'p4', 't7').moves[1]!.at], ['scalePunch', expect.closeTo(0, 1)]]) // at the playhead, on the scene's first frame
  }
  await check()

  const until = async (name: string, key: string) => {
    const button = a.page.locator('.right').getByRole('button', { name })
    let n = 0
    for (; await button.isEnabled(); n++) await saving(() => press(key))
    return n
  }
  const steps = await until('Undo', 'Meta+z')
  expect((await a.saved()).scenes).toEqual(original.scenes)
  expect(await until('Redo', 'Shift+Meta+z')).toBe(steps)
  await check()

  await a.app.evaluate(({ dialog }, folder) => void (dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [folder] })) as never), folder)
  await press('Meta+e')
  const panel = a.page.locator('.export')
  await panel.getByRole('button', { name: 'Choose' }).click()
  await panel.getByTitle(folder).waitFor()
  await panel.getByLabel('Name').fill('Mine')
  await press('Enter')
  await panel.getByRole('button', { name: 'Show in Finder' }).waitFor({ timeout: 40_000 })
  expect(readdirSync(folder)).toEqual(['Mine.mp4'])
}, 90_000)
