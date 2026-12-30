import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { TextLayer } from '../../src/document/schema.ts'
import { type Running, startApp } from '../helpers/app.ts'

let a: Running, id: string
const ROOT = join(import.meta.dirname, '../..')
const title = async () => (await a.saved()).scenes.flatMap((s) => s.layers).find((l) => l.id === id) as TextLayer
const mine = (size: number) => a.page.evaluate(([id, size]) => testing.change([{ op: 'setLayer', layer: id as string, set: { size } }], `Size to ${size}`), [id, size] as const)
/** Claude tries to change the size you set. */
async function claude(size: number) {
  const revision = await a.page.evaluate(() => testing.get().shared!.revision)
  const edit = JSON.stringify({ dir: a.dir, revision, label: 'Smaller', reason: 'To make room for the bubbles', commands: [{ op: 'setLayer', layer: id, set: { size } }] })
  await promisify(execFile)(process.execPath, [join(ROOT, 'scripts/call.ts'), 'edit', edit]).catch(() => {})
  await a.page.waitForSelector('.ask')
}
beforeAll(async () => {
  a = await startApp('playful')
  id = (await a.saved()).scenes[1]!.layers.find((l) => l.type === 'text')!.id
  await mine(300)
})
afterAll(() => a.close())

test('the card shows what Claude wants, and Keep mine is the default', async () => {
  await claude(260)
  const card = await a.page.innerText('.ask')
  expect(card).toMatch(/Claude wants to change your edit/)
  expect(card).toMatch(/To make room for the bubbles/)
  expect(card).toContain((await title()).name)
  expect(card.replace(/\s+/g, ' ')).toMatch(/Size 300 to 260/)
  await a.page.keyboard.press('Enter')
  await a.page.waitForSelector('.ask', { state: 'detached' })
  expect((await title()).size).toBe(300)
})
test('the card never takes the keyboard while you type in a field', async () => {
  await a.page.evaluate(() => {
    const field = document.createElement('input')
    field.id = 'field'
    document.body.append(field)
    field.focus()
  })
  await claude(260)
  await a.page.keyboard.type('hello')
  await a.page.keyboard.press('Enter')
  expect(await a.page.inputValue('#field')).toBe('hello')
  expect(await a.page.isVisible('.ask')).toBe(true)
  await a.page.evaluate(() => document.getElementById('field')!.remove())
})
test('Allow applies it', async () => {
  await a.page.click('.ask >> text=Allow')
  await a.page.waitForSelector('.ask', { state: 'detached' })
  const t = await title()
  expect([t.size, t.yours]).toEqual([260, ['size']])
})
test('History lists newest first, with You and Claude, and a click goes back', async () => {
  await a.page.click('text=History')
  const lines = () => a.page.locator('.h').allInnerTexts().then((all) => all.map((x) => x.replace(/\s+/g, ' ')))
  expect((await lines())[0]).toMatch(/^Claude Smaller \d\d:\d\d$/)
  expect((await lines())[1]).toMatch(/^You Size to 300 /)
  await a.page.click('.h >> nth=1')
  await a.page.waitForFunction(() => testing.get().shared!.log.at(-1)!.label.startsWith('Back to'))
  expect((await title()).size).toBe(300)
  expect((await lines())[0]).toMatch(/^You Back to: Size to 300 /)
})
test('Allow shows the card again when you changed more since then', async () => {
  await claude(240)
  await mine(310)
  await a.page.click('.ask >> text=Allow')
  await a.page.waitForSelector('.ask >> text=look once more')
  expect((await title()).size).toBe(310)
  await a.page.click('.ask >> text=Keep mine')
  await a.page.waitForSelector('.ask', { state: 'detached' })
  await mine(300)
})
