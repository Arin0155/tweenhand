import { execFile } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { openProject } from '../../src/document/store.ts'
import { type Running, startApp } from '../helpers/app.ts'

let a: Running
beforeAll(async () => void (a = await startApp('playful')))
afterAll(() => a.close())
const ROOT = join(import.meta.dirname, '../..')
const revision = () => a.page.evaluate(() => testing.get().shared!.revision)

test('Claude saves while you drag, and both changes survive', async () => {
  const [one, two] = (await a.saved()).scenes[0]!.layers.filter((l) => l.type !== 'group'), before = await revision()
  await a.page.evaluate((id) => testing.draft([{ op: 'setLayer', layer: id, set: { transform: { x: 111 } } }], 'Move'), one!.id)
  await promisify(execFile)(process.execPath, [join(ROOT, 'scripts/call.ts'), 'edit', JSON.stringify({ dir: a.dir, revision: before, label: 'Move it', commands: [{ op: 'setLayer', layer: two!.id, set: { transform: { x: 222 } } }] })])
  await a.page.waitForFunction((r) => testing.get().shared!.revision > r, before)
  const x = (id: string) => a.page.evaluate((id) => testing.project()!.scenes[0]!.layers.find((l) => l.id === id)!.transform.x, id)
  expect([await x(one!.id), await x(two!.id)]).toEqual([111, 222]) // the drag is still on screen, on top of Claude's change
  await a.page.evaluate(() => testing.commit())
  const saved = (await a.saved()).scenes[0]!.layers
  expect([one, two].map((l) => saved.find((y) => y.id === l!.id)!.transform.x)).toEqual([111, 222])
  expect(await a.page.evaluate(() => testing.get().draft)).toBeNull()
  expect((await a.page.evaluate(() => testing.get().shared!.log)).slice(-2).map((l) => [l.by, l.label])).toEqual([['claude', 'Move it'], ['user', 'Move']])
})
test('an unreadable project keeps the last good picture and writes nothing', async () => {
  const file = join(a.dir, 'project.json'), good = await readFile(file, 'utf8')
  await writeFile(file, '{')
  await a.page.waitForSelector('.problem')
  expect(await a.page.innerText('.problem')).toMatch(/damaged/)
  expect(await a.page.evaluate(() => testing.project()!.scenes.length)).toBe(4)
  const refused = await a.page.evaluate(() => window.bridge.edit([{ op: 'setProject', set: { name: 'x' } }], 'x').then(() => '', (e: Error) => e.message))
  expect(refused).toMatch(/damaged/)
  expect(await readFile(file, 'utf8')).toBe('{')
  await writeFile(file, good)
  await a.page.waitForSelector('.problem', { state: 'detached' })
  expect((await openProject(a.dir)).scenes).toHaveLength(4)
})
test('a picture that changes on disk changes in the preview', async () => {
  const heard = a.page.evaluate(() => new Promise<string[]>((done) => window.bridge.onChanged(done)))
  await writeFile(join(a.dir, 'assets', 'new.png'), 'x').catch(async () => {
    const { mkdir } = await import('node:fs/promises')
    await mkdir(join(a.dir, 'assets'))
    await writeFile(join(a.dir, 'assets', 'new.png'), 'x')
  })
  expect(await heard).toContain(join(a.dir, 'assets', 'new.png'))
})
