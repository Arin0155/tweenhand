import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { applyCommands } from '../../src/document/commands.ts'
import { encodePng } from '../../src/engine/skia.ts'
import { type Clip, grab, onScreen, type Running, show, startApp } from '../helpers/app.ts'
import { meanDiff, pixel, testEngine } from '../helpers/image.ts'

const e = await testEngine()
describe.each<Clip>(['clean', 'playful'])('%s', (clip) => {
  let a: Running
  beforeAll(async () => void (a = await startApp(clip)))
  afterAll(() => a.close())

  // Other work on the computer can disturb one run, so it may try three times.
  if (clip === 'clean') test('plays the heaviest clip at 30 frames a second', { retry: 2 }, async () => {
    const slots = (seconds: number) => a.page.evaluate(async (seconds) => {
      const seen: number[] = [], stop = testing.onDrawn(() => seen.push(performance.now()))
      testing.set({ quality: 0.5 })
      testing.play()
      const from = performance.now()
      await new Promise((r) => setTimeout(r, seconds * 1000))
      testing.stop()
      stop()
      return new Set(seen.map((t) => Math.floor((t - from) / (1000 / 30)))).size / (seconds * 30)
    }, seconds)
    await show(a, 0)
    await slots(10)
    await show(a, 3)
    expect(await slots(3)).toBeGreaterThan(0.95)
  })
  if (clip === 'playful') test('comes back after losing the graphics context', async () => {
    await show(a, 2.4)
    const before = await a.page.locator('.frame').screenshot()
    await a.page.evaluate(() => testing.worker({ type: 'lose' }))
    await a.page.waitForTimeout(600)
    await show(a, 0)
    await show(a, 2.4)
    expect(Buffer.compare(await a.page.locator('.frame').screenshot(), before)).toBe(0)
  })
  if (clip === 'playful') test('Space plays, the arrows step, Home and End go to the ends', async () => {
    const t = () => a.page.evaluate(() => testing.get().t), press = (k: string) => a.page.keyboard.press(k)
    await press('Home')
    expect(await t()).toBe(0)
    await press('ArrowRight')
    expect(await t()).toBeCloseTo(1 / 60, 5)
    await press('Shift+ArrowRight')
    expect(await t()).toBeCloseTo(11 / 60, 5)
    await press('ArrowLeft')
    expect(await t()).toBeCloseTo(10 / 60, 5)
    expect(await a.page.innerText('.tc')).toBe('00:00.16 / 00:10.00')
    await press('End')
    expect(await t()).toBeCloseTo(10 - 1 / 60, 5)
    await press('Home')
    await press('Space')
    await a.page.waitForTimeout(500)
    await press('Space')
    const stopped = await t()
    expect(stopped).toBeGreaterThan(0.2)
    await a.page.waitForTimeout(200)
    expect(await t()).toBe(stopped)
  })
})

test('missing pictures show the placeholder, and appear once the file is there', async () => {
  const a = await startApp('playful')
  try {
    const p = applyCommands(await a.saved(), [{ op: 'addLayer', scene: 'p1', layer: { type: 'image', id: 'pic', name: 'Pic', asset: 'assets/later.png', width: 400, height: 400 } }])
    await a.page.evaluate((c) => window.bridge.edit(c as never, 'Picture'), [{ op: 'addLayer', scene: 'p1', layer: p.scenes[0]!.layers.at(-1) }])
    const middle = async () => { const g = await grab(a, 0.5, 0.25, 1); return pixel(g.rgba, g.width, g.width / 2 + 2, g.height / 2 + 2) }
    const missing = await middle()
    expect(missing[1]).toBe(0) // magenta or black
    mkdirSync(join(a.dir, 'assets'), { recursive: true })
    writeFileSync(join(a.dir, 'assets/later.png'), encodePng(e, new Uint8Array(400).map((_, i) => [20, 200, 90, 255][i % 4]!), 10, 10))
    await a.page.evaluate((path) => testing.worker({ type: 'changed', paths: [path] }), join(a.dir, 'assets/later.png'))
    expect(await middle()).toEqual([20, 200, 90])
  } finally {
    await a.close()
  }
})

test('comes back when the graphics process crashes, and stops with a message when it keeps crashing', async () => {
  const a = await startApp('playful'), app = a.app.process()
  const shot = () => a.page.locator('.frame').screenshot(), crash = () => a.app.evaluate(({ app }) => void process.kill(app.getAppMetrics().find((x) => x.type === 'GPU')!.pid, 'SIGKILL'))
  /** Does the worker draw when it is asked to? */
  const draws = () => a.page.evaluate(() => new Promise((done) => {
    const ask = setInterval(() => testing.worker({ type: 'show', t: testing.get().t }), 100), end = (yes: boolean) => (clearInterval(ask), stop(), done(yes))
    const stop = testing.onDrawn(() => end(true))
    setTimeout(() => end(false), 2500)
  }))
  try {
    await show(a, 2.4)
    const before = await shot()
    for (let i = 1; i <= 3; i++) {
      await crash()
      await a.page.waitForTimeout(700)
      expect(await draws(), `after crash ${i}`).toBe(true)
    }
    await crash()
    await a.page.waitForSelector('.message')
    expect(await a.page.innerText('.message')).toMatch(/graphics chip stopped/)
    expect(await draws()).toBe(false)
    await a.page.getByRole('button', { name: 'Try again' }).click()
    expect(await draws()).toBe(true)
    await show(a, 0)
    await show(a, 2.4)
    expect(Buffer.compare(await shot(), before)).toBe(0)
  } finally {
    app.kill('SIGKILL')
  }
})

test.each([['an adjustment', { type: 'adjustment', effects: [{ id: 'e', effect: 'adjust', params: { saturation: -60 } }] }], ['glass', { type: 'shape', width: 900, height: 600, effects: [{ id: 'e', effect: 'glass', params: {} }] }]])('the screen shows %s as the export does', async (name, layer) => {
  const a = await startApp('playful')
  try {
    await a.page.evaluate(({ layer }) => testing.change([{ op: 'addLayer', scene: testing.project()!.scenes[0]!.id, layer: { id: 'over', name: 'Over', ...layer } }] as never, 'Over'), { layer })
    await a.page.evaluate(() => testing.select([]))
    // The screenshot is in the colours of this Mac's screen, which alone makes about 10. A black preview makes over 100.
    await expect.poll(async () => meanDiff(...(await onScreen(a, 2))), { timeout: 8000 }).toBeLessThan(20)
  } finally {
    await a.close()
  }
})
