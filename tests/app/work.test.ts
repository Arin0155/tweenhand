import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { Command } from '../../src/document/commands.ts'
import type { Layer, TextLayer } from '../../src/document/schema.ts'
import { openProject } from '../../src/document/store.ts'
import { copyClip, launch, type Running, show, startApp } from '../helpers/app.ts'

// What you do in the window stays, whatever else happens at the same moment.
let a: Running
const ROOT = join(import.meta.dirname, '../..')
const revision = () => a.page.evaluate(() => testing.get().shared!.revision)
const saved = (after: number) => a.page.waitForFunction((n) => testing.get().shared!.revision > n && !testing.get().draft, after)
const layer = async <T extends Layer = TextLayer>(id: string) => (await a.saved()).scenes.flatMap((s) => s.layers).find((l) => l.id === id) as T
const select = (...ids: string[]) => a.page.evaluate((ids) => testing.select(ids), ids)
const field = (label: string) => a.page.getByLabel(label, { exact: true })
/** Claude saves a change. */
async function claude(...commands: Command[]) {
  const before = await revision()
  await promisify(execFile)(process.execPath, [join(ROOT, 'scripts/call.ts'), 'edit', JSON.stringify({ dir: a.dir, revision: before, label: 'By Claude', commands })])
  await a.page.waitForFunction((r) => testing.get().shared!.revision > r, before)
}
/** Chooses an item of the menu bar, as its shortcut does. */
const menu = (label: string) => a.app.evaluate(({ Menu }, label) => Menu.getApplicationMenu()!.items.flatMap((i) => i.submenu?.items ?? []).find((i) => i.label === label)!.click(), label)

describe('in one window', () => {
  beforeAll(async () => {
    a = await startApp('playful')
    await show(a, 6)
  })
  afterAll(() => void a.app.process().kill('SIGKILL'))

  test('Claude adds a move while you drag the setting of another, and both stay', async () => {
    await a.page.evaluate(() => testing.change([{ op: 'setLayer', layer: 't4', set: { moves: [{ id: 'mine', move: 'wave' }] } }], 'A move'))
    await select('t4')
    const box = (await a.page.locator('.use label', { hasText: /^Length$/ }).boundingBox())!, { duration } = (await layer('t4')).moves[0]!, before = await revision()
    await a.page.mouse.move(box.x + 5, box.y + 5)
    await a.page.mouse.down()
    await a.page.mouse.move(box.x + 25, box.y + 5, { steps: 4 })
    await claude({ op: 'setLayer', layer: 't4', set: { moves: { theirs: { id: 'theirs', move: 'scalePunch' } } } })
    await a.page.mouse.move(box.x + 45, box.y + 5, { steps: 4 })
    await a.page.mouse.up()
    await saved(before + 1)
    const { moves } = await layer('t4')
    expect(moves.map((m) => m.id)).toEqual(['mine', 'theirs'])
    expect(moves[0]!.duration).toBeCloseTo(duration + 0.4, 5)
  })
  test('a field you only clicked does not write its old value back', async () => {
    await select('ball3')
    await a.page.getByRole('textbox', { name: 'Opacity', exact: true }).click()
    await claude({ op: 'setLayer', layer: 'ball3', set: { transform: { opacity: 0.4 } } })
    await a.page.getByRole('textbox', { name: 'Opacity', exact: true }).blur()
    await a.page.waitForTimeout(200)
    expect([(await layer('ball3')).transform.opacity, (await layer('ball3')).yours]).toEqual([0.4, []])
  })
  test('undo while you type takes back the typing, not your last step', async () => {
    await a.page.evaluate(() => testing.change([{ op: 'setLayer', layer: 't4', set: { size: 210 } }], 'Size'))
    await select('t4')
    const words = (await layer('t4')).text, before = await revision(), text = a.page.getByRole('textbox', { name: 'Text', exact: true })
    await text.click()
    await a.page.keyboard.press('End')
    await a.page.keyboard.type('xyz')
    for (const left of ['xy', 'x', '']) {
      await menu('Undo')
      await expect.poll(() => text.inputValue()).toBe(words + left)
    }
    expect([await revision(), (await layer('t4')).size]).toEqual([before, 210])
    await menu('Redo')
    await expect.poll(() => text.inputValue()).toBe(`${words}x`)
    await text.blur()
    await saved(before)
    expect((await layer('t4')).text).toBe(`${words}x`)
    // With nothing being typed it is the last step again.
    await menu('Undo')
    await expect.poll(async () => (await layer('t4')).text).toBe(words)
  })
  test('a menu command while you type saves the typing first', async () => {
    await select('t4')
    const count = (await a.saved()).scenes[2]!.layers.length, before = await revision()
    await a.page.getByRole('textbox', { name: 'Text', exact: true }).fill('fresh')
    await menu('Copy Right Here')
    await a.page.waitForFunction((n) => testing.get().shared!.project.scenes[2]!.layers.length > n, count)
    await saved(before)
    expect((await a.saved()).scenes[2]!.layers.filter((l) => l.type === 'text' && l.text === 'fresh')).toHaveLength(2)
  })
  test('arrow keys leave locked layers where they are', async () => {
    const { x } = (await layer('ball3')).transform
    await a.page.evaluate(() => testing.change([{ op: 'setLayer', layer: 'ball3', set: { locked: true } }], 'Lock'))
    await select('ball3')
    const before = await revision()
    await a.page.keyboard.press('ArrowRight')
    await a.page.waitForTimeout(200)
    expect([(await layer('ball3')).transform.x, await revision()]).toEqual([x, before])
  })
  test('damaged files of the app itself are ignored', async () => {
    await a.app.evaluate(async ({ app }) => {
      const { writeFileSync } = process.getBuiltinModule('fs')
      for (const f of ['recent.json', 'export.json']) writeFileSync(`${app.getPath('userData')}/${f}`, '')
    })
    expect(await a.page.evaluate(() => window.bridge.recent())).toEqual([])
    expect((await a.page.evaluate(() => window.bridge.exportPlace(false))).folder).toMatch(/Movies$/)
  })
})

test.each(['in the settings', 'on the preview'])('quitting while you type %s saves the words', async (where) => {
  const dir = copyClip('playful')
  a = await launch(dir)
  const app = a.app.process()
  try {
    await show(a, 6)
    await select('t4')
    if (where === 'on the preview') await a.page.evaluate(() => testing.set({ editing: 't4' }))
    await (where === 'on the preview' ? field('Text on the preview') : a.page.getByRole('textbox', { name: 'Text', exact: true })).fill('last words')
    const gone = new Promise((done) => app.once('exit', done))
    await a.app.evaluate(({ app }) => void setTimeout(() => app.quit(), 0))
    await gone
    expect((await openProject(dir)).scenes[2]!.layers.find((l): l is TextLayer => l.id === 't4')!.text).toBe('last words')
  } finally {
    app.kill('SIGKILL')
  }
})
