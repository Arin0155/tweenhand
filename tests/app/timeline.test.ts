import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseProject } from '../../src/document/schema.ts'
import { createProject } from '../../src/document/store.ts'
import { meanDiff } from '../helpers/image.ts'
import { grab, launch, type Running, show, startApp } from '../helpers/app.ts'

let a: Running
const START = 4.8
const scenes = async () => (await a.saved()).scenes
const layers = async () => (await scenes())[2]!.layers
const layer = async (id: string) => (await layers()).find((l) => l.id === id)!
const selection = () => a.page.evaluate(() => testing.get().selection)
/** A row of the timeline. Only those in view exist, so this scrolls until it is there, together with another one if asked. */
async function line(id: string, other = id) {
  const at = `.tl [data-row="${id}"]`
  await a.page.evaluate(async (at) => {
    const el = document.querySelector('.tl')!, there = () => at.every((x) => {
      const r = document.querySelector(x)?.getBoundingClientRect(), b = el.getBoundingClientRect()
      return r && r.top >= b.top + 26 && r.bottom < b.bottom - 20
    })
    for (let top = 0; !there() && top < el.scrollHeight; top += 60) {
      el.scrollTop = top
      await new Promise((d) => requestAnimationFrame(() => requestAnimationFrame(d)))
    }
  }, [at, `.tl [data-row="${other}"]`])
  return a.page.locator(at)
}
/** Screen pixels for a second of the timeline. */
const px = () => a.page.evaluate(() => Number(document.querySelector<HTMLElement>('.tl')!.dataset.px))
/** Does something and waits until it is saved. */
async function saving(job: () => Promise<unknown>) {
  const before = await a.page.evaluate(() => testing.get().shared!.revision)
  await job()
  await a.page.waitForFunction((n) => testing.get().shared!.revision > n && !testing.get().draft, before)
}
async function drag(from: { x: number; y: number }, dx: number, dy = 0, hold?: string) {
  if (hold) await a.page.keyboard.down(hold)
  await a.page.mouse.move(from.x, from.y)
  await a.page.mouse.down()
  for (let i = 1; i <= 6; i++) await a.page.mouse.move(from.x + (dx * i) / 6, from.y + (dy * i) / 6)
  await a.page.mouse.up()
  if (hold) await a.page.keyboard.up(hold)
}
const middle = async (what: ReturnType<Running['page']['locator']>, at = 0.5) => {
  const b = (await what.boundingBox())!
  return { x: b.x + b.width * at, y: b.y + b.height / 2 }
}
beforeAll(async () => {
  a = await startApp('playful')
  a.page.setDefaultTimeout(3000)
  await show(a, START + 1)
})
beforeEach(() => a.page.evaluate(() => testing.select([])))
afterEach(async () => {
  // Every test starts from the same project.
  await a.page.evaluate(() => window.bridge.goTo(testing.get().shared!.log[0]!.revision))
  await a.page.evaluate((t) => testing.show(t), START + 1)
})
afterAll(() => a.close())

test('dragging a bar moves it and snaps to the playhead', async () => {
  await show(a, START + 0.7)
  const bar = (await line('mini0')).locator('.bar'), was = await layer('mini0'), k = await px()
  await saving(async () => drag(await middle(bar, 0.72), (0.7 - was.start) * k + 2))
  const now = await layer('mini0')
  expect(now.start).toBeCloseTo(0.7, 5)
  expect(now.end - now.start).toBeCloseTo(was.end - was.start, 5)
  expect(await selection()).toEqual(['mini0'])
  await saving(async () => drag(await middle(bar, 0.72), 5, 0, 'Meta'))
  expect((await layer('mini0')).start * 60 % 1).toBeCloseTo(0, 5) // on a frame, but no longer on the playhead
  expect((await layer('mini0')).start).toBeGreaterThan(0.7)
})
test('dragging an edge trims, dragging a keyframe or a move changes only that', async () => {
  const k = await px(), was = await layer('mini1')
  await saving(async () => drag(await middle((await line('mini1')).locator('.side.r')), -0.5 * k, 0, 'Meta'))
  expect((await layer('mini1')).end).toBeCloseTo(Math.round((was.end - 0.5) * 60) / 60, 1)
  const old = await layer('ball3'), first = (await line('ball3')).locator('.key').nth(1), before = JSON.stringify(old.transform)
  await saving(async () => drag(await middle(first), 0.2 * k, 0, 'Meta'))
  const now = await layer('ball3')
  expect([now.start, now.end]).toEqual([old.start, old.end])
  expect(JSON.stringify(now.transform)).not.toBe(before)
  await (await line('t3')).locator('.tw button').click()
  const move = (await layer('t3')).moves[0]!
  await saving(async () => drag(await middle((await line(`t3/${move.id}`)).locator('.mv')), 0.25 * k, 0, 'Meta'))
  expect((await layer('t3')).moves[0]!.at).toBeCloseTo(move.at + 0.25, 1)
  expect((await layer('t3')).moves[0]!.duration).toBe(move.duration)
})
test('letters stand on their move at the time they come in', async () => {
  await a.page.evaluate(() => testing.select(['t4']))
  await (await line('t4')).locator('.tw button').click()
  const move = (await line('t4/in')).locator('.mv')
  await expect.poll(async () => (await move.locator('b').allTextContents()).sort().join('')).toBe('aklt')
})
test('dropping a layer into a group keeps it where it was on screen', async () => {
  const t = START + 1, before = await grab(a, t, 0.5, 1)
  // The row to drop on is right above the first one in view, so finding it scrolls the list.
  await (await line('mini0')).evaluate(async (el) => ((document.querySelector('.tl')!.scrollTop += el.getBoundingClientRect().top - document.querySelector('.tl')!.getBoundingClientRect().top - 27), await new Promise((d) => setTimeout(d, 100))))
  const from = await middle((await line('mini0', 'mini1')).locator('.tag')), to = await middle((await line('mini1', 'mini0')).locator('.tag'))
  await saving(() => drag(from, 0, to.y - from.y))
  expect((await layer('mini0')).parent, await a.page.evaluate(() => testing.get().shared!.log.at(-1)!.label)).toBe('mini1')
  expect(meanDiff((await grab(a, t, 0.5, 1)).rgba, before.rgba)).toBeLessThan(0.2)
  expect(await (await line('mini0')).isVisible()).toBe(true)
})
test('dropping a layer between others changes the order', async () => {
  const from = await middle((await line('t5', 'ball3')).locator('.tag')), to = await middle((await line('ball3', 't5')).locator('.tag'))
  await saving(() => drag(from, 0, to.y - from.y - 8))
  const ids = (await layers()).map((l) => l.id)
  expect(ids.indexOf('t5')).toBe(ids.indexOf('ball3') + 1)
})
test('eye, lock and name can be changed in the row', async () => {
  const row = await line('ball3')
  await row.locator('.tag').hover()
  await saving(() => row.getByRole('button', { name: /Hide/ }).click())
  await saving(() => row.getByRole('button', { name: /Lock/ }).click())
  await row.locator('.nm').dblclick()
  await a.page.keyboard.type('Sun')
  await saving(() => a.page.keyboard.press('Enter'))
  expect(await layer('ball3')).toMatchObject({ hidden: true, locked: true, name: 'Sun' })
})
test('shortcuts copy, delete, group, cut in two and trim', async () => {
  const count = (await layers()).length, keys = a.page.keyboard
  await (await line('ball3')).locator('.nm').click()
  await saving(() => keys.press('Meta+d'))
  const [made] = await selection()
  expect(made).not.toBe('ball3')
  await saving(() => keys.press('Backspace'))
  expect((await layers()).length).toBe(count)

  await (await line('ball3')).locator('.nm').click()
  await (await line('t3')).locator('.nm').click({ modifiers: ['Shift'] })
  await saving(() => keys.press('Meta+g'))
  const [group] = await selection()
  expect([(await layer('ball3')).parent, (await layer('t3')).parent]).toEqual([group, group])
  await saving(() => keys.press('Shift+Meta+g'))
  expect((await selection()).sort()).toEqual(['ball3', 't3'])

  await (await line('ball3')).locator('.nm').click()
  await saving(() => keys.press('Shift+Meta+d'))
  const [second] = await selection()
  expect([(await layer('ball3')).end, (await layer(second!)).start]).toEqual([1, 1])
  await (await line('mini0')).locator('.nm').click()
  await saving(() => keys.press('Alt+BracketLeft'))
  expect((await layer('mini0')).start).toBe(1)
  await saving(() => keys.press(']'))
  expect((await layer('mini0')).end).toBeCloseTo(1.2, 5) // it stops at the start of the scene
}, 20_000)
test('copied layers can be pasted into another scene', async () => {
  await (await line('ball3')).locator('.nm').click()
  await a.page.keyboard.press('Meta+c')
  await show(a, 0.5)
  await saving(() => a.page.keyboard.press('Meta+v'))
  const [s1] = await scenes()
  expect(s1!.layers.at(-1)).toMatchObject({ name: (await layer('ball3')).name, end: s1!.duration })
  expect(await selection()).toEqual([s1!.layers.at(-1)!.id])
})
test('stagger is in the right-click menu, with a step in frames', async () => {
  await (await line('mini0')).locator('.nm').click()
  await (await line('mini1')).locator('.nm').click({ modifiers: ['Shift'] })
  await (await line('mini1')).locator('.nm').click({ button: 'right' })
  const step = a.page.getByLabel('Frames between them')
  await step.fill('6')
  await saving(() => step.press('Enter'))
  expect((await layer('mini1')).start - (await layer('mini0')).start).toBeCloseTo(0.1, 5)
})
test('a layer that cannot be shown right has a warning on its row', async () => {
  await a.page.evaluate(() => testing.change([{ op: 'setLayer', layer: 't3', set: { font: 'No Such Font' } }], 'x'))
  await (await line('t3')).getByRole('img', { name: /No Such Font/ }).waitFor()
})
test('a match move or a camera move that lost its layer has a warning at its scene', async () => {
  const [first] = await a.page.evaluate(() => testing.project()!.scenes.map((s) => s.id))
  await a.page.evaluate((scene) => testing.change([{ op: 'setScene', scene, set: { transition: { type: 'matchMove', pairs: [{ from: 'gone', to: 'gone' }] } } }], 'x'), first)
  await a.page.locator(`.sc[data-scene="${first}"]`).getByRole('img', { name: /match move names layer "gone"/ }).waitFor()
  await a.page.locator(`[data-cut="${first}"]`).click()
  await a.page.locator('.ins .warn', { hasText: 'gone' }).waitFor()
  await a.page.evaluate((scene) => testing.change([{ op: 'setScene', scene, set: { transition: null } }], 'x'), first)
  await a.page.locator('.sc .bad').waitFor({ state: 'detached' })
})
test('a scene that begins between two frames opens on its own first frame', async () => {
  // The last scene begins at 7.42 s, which is frame 445.2.
  const now = () => a.page.evaluate(() => Math.round(testing.get().t * 60)), film = a.page.locator('.film .sc')
  await film.nth(3).click()
  await expect.poll(now).toBe(446)
  await a.page.waitForFunction(() => document.querySelector('.film .sc:nth-of-type(4)')?.classList.contains('on') && document.querySelector('.tl [data-row="t7"]'))
  const ruler = (await a.page.locator('.ruler').boundingBox())!
  await a.page.mouse.click(ruler.x + 200, ruler.y + 8)
  expect(await now()).toBeGreaterThan(446)
  await a.page.mouse.click(ruler.x + 2, ruler.y + 8)
  expect(await now()).toBe(446)
})
test('reordering scenes keeps their contents', async () => {
  const before = await scenes(), film = a.page.locator('.film .sc'), from = await middle(film.nth(2)), to = await middle(film.nth(0), 0.1)
  await saving(() => drag(from, to.x - from.x))
  const after = await scenes()
  expect(after.map((s) => s.id)).toEqual(['p3', 'p1', 'p2', 'p4'])
  expect(after[0]).toEqual({ ...before[2]!, yours: after[0]!.yours })
  const edge = await middle(a.page.locator('.film .sc').nth(0).locator('.side'))
  await saving(() => drag(edge, 40))
  expect((await scenes())[0]!.duration).toBeGreaterThan(before[2]!.duration)
  await saving(() => a.page.getByRole('button', { name: 'Add a scene' }).click())
  expect((await scenes()).length).toBe(5)
})
test('a scene stops getting shorter where its last layer begins, and says so', async () => {
  const third = (await scenes()).findIndex((s) => s.id === 'p3'), box = (await a.page.locator('.film .sc').nth(third).locator('.side.end').boundingBox())!, before = (await scenes())[third]!
  const late = Math.max(...before.layers.filter((l) => l.end === before.duration).map((l) => l.start))
  await saving(async () => {
    await a.page.mouse.move(box.x + box.width / 2, box.y + 10)
    await a.page.mouse.down()
    await a.page.mouse.move(box.x - 400, box.y + 10, { steps: 6 })
    await a.page.mouse.up()
  })
  const { duration } = (await scenes())[third]!
  expect(duration).toBeGreaterThan(late)
  expect(duration).toBeLessThanOrEqual(late + 1 / 30)
  expect(await a.page.innerText('.message')).toMatch(/begins at [\d.]+ s, so this scene cannot end before that/)
  await a.page.click('.message >> text=OK')
  await a.page.keyboard.press('Meta+z')
  await expect.poll(async () => (await scenes())[third]!.duration).toBe(before.duration)
})
test('scenes have small pictures of themselves', async () => {
  await a.page.waitForFunction(() => {
    const all = [...document.querySelectorAll<HTMLCanvasElement>('.film canvas')]
    return new Set(all.map((c) => c.closest('.sc'))).size === 4 && all.every((c) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 3 && v > 0))
  })
})

test('a layer with 1000 neighbours scrolls smoothly', async () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'tweenhand-many-')), 'many')
  await createProject(dir, parseProject({ version: 2, name: 'Many', width: 640, height: 360, fps: 30, scenes: [{ id: 's', duration: 5, layers: Array.from({ length: 1001 }, (_, i) => ({ type: 'shape', id: `l${i}`, name: `Layer ${i}`, width: 4, height: 4, start: (i % 40) / 10, transform: { x: { keys: [{ t: 0, v: 0 }, { t: 0.5, v: 5 }] } } })) }] }))
  const many = await launch(dir)
  try {
    const { rows, median } = await many.page.evaluate(async () => {
      const el = document.querySelector('.tl')!, frames: number[] = []
      let last = 0, rows = 0
      for (let i = 0; i < 90; i++) {
        const now = await new Promise<number>(requestAnimationFrame)
        if (last) frames.push(now - last)
        last = now
        el.scrollTop += 60
        rows = Math.max(rows, document.querySelectorAll('.tl [data-row]').length)
      }
      return { rows, median: frames.sort((a, b) => a - b)[frames.length >> 1]! }
    })
    expect(rows).toBeGreaterThan(5)
    expect(rows).toBeLessThan(80)
    expect(median).toBeLessThan(17) // a screen refresh at 60 Hz is 16.7
  } finally {
    await many.close()
  }
}, 30_000)
