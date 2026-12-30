import { mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { serve } from '../../src/app/main/files.ts'
import type { Project } from '../../src/document/schema.ts'
import { prepare } from '../../src/document/recordings.ts'
import { copyClip, grab, launch, type Running, show } from '../helpers/app.ts'
import { film, numberOf, ownCache } from '../helpers/film.ts'

let a: Running, cache: string, dir: string
beforeAll(async () => {
  cache = ownCache()
  dir = copyClip('playful')
  mkdirSync(join(dir, 'assets'), { recursive: true })
  film(join(dir, 'assets/demo.mp4'), { size: '640x360' })
  const file = join(dir, 'project.json'), p = JSON.parse(readFileSync(file, 'utf8')) as Project
  writeFileSync(file, JSON.stringify({ ...p, overlay: undefined, scenes: [{ ...p.scenes[2]!, duration: 5, transition: undefined, layers: [] }] }))
  a = await launch(dir)
  a.page.setDefaultTimeout(5000)
})
afterAll(() => a?.close())
const saving = async (job: () => Promise<unknown>) => {
  const before = await a.page.evaluate(() => testing.get().shared!.revision)
  await job()
  await a.page.waitForFunction((n) => testing.get().shared!.revision > n && !testing.get().draft, before)
}
const layer = async () => (await a.saved()).scenes.flatMap((s) => s.layers).find((l) => l.type === 'recording')!
const ready = () => a.page.waitForFunction(() => Object.values(testing.get().recordings).some((r) => r.share === 1))
/** The number of the frame in the middle of the picture. */
const seen = async (t: number, from = 16) => {
  const g = await grab(a, t, 0.25, 1), i = ((g.height >> 1) * g.width + (g.width >> 1)) * 4
  return numberOf(g.rgba[i]!, from)
}

test('from the library onto the frame, with its own length, and the right frame shows', async () => {
  await show(a, 0)
  await a.page.locator('.lib').getByRole('tab', { name: 'Files' }).click()
  await saving(() => a.page.locator('.lib .card').filter({ hasText: 'demo.mp4' }).dblclick())
  expect(await layer()).toMatchObject({ type: 'recording', asset: 'assets/demo.mp4', width: 640, height: 360, end: expect.closeTo(3, 1) })
  await ready()
  expect(await seen(1)).toBe(30)
})
test('trim, speed and fit in the settings', async () => {
  const ins = a.page.locator('.ins'), type = async (name: string, v: string) => saving(async () => {
    await ins.getByLabel(name, { exact: true }).fill(v)
    await ins.getByLabel(name, { exact: true }).press('Enter')
  })
  await type('Trim start', '1')
  await type('Speed', '2')
  expect(await seen(0.5)).toBe(60)
  await saving(() => ins.getByRole('button', { name: /Fit the layer/ }).click())
  expect((await layer()).end).toBeCloseTo(1, 1)
})
test('a bar longer than the film says that the last picture stays', async () => {
  await a.page.evaluate(() => testing.set({ message: null }))
  await show(a, 3)
  await saving(() => a.page.keyboard.press('Alt+]'))
  await expect.poll(() => a.page.locator('.message').textContent()).toMatch(/last picture stays/)
})
test('an emptied cache is filled again by itself, with the placeholder meanwhile', async () => {
  for (const f of [...(await a.page.evaluate(() => Object.values(testing.get().recordings).map((r) => r.folder!)))]) rmSync(f, { recursive: true })
  await expect.poll(() => seen(0.4), { timeout: 8000 }).toBe(54)
})
test('a replaced file never shows an old picture', async () => {
  film(join(dir, 'assets/next.mp4'), { size: '640x360', from: 100 })
  renameSync(join(dir, 'assets/next.mp4'), join(dir, 'assets/demo.mp4'))
  await expect.poll(() => seen(0.4, 100), { timeout: 8000 }).toBe(54)
})
test('a file that is no film says so on the layer', async () => {
  await show(a, 1)
  writeFileSync(join(dir, 'assets/demo.mp4'), 'no film')
  await expect.poll(() => a.page.locator('.preparing').textContent(), { timeout: 8000 }).toMatch(/Cannot be read/)
})
test('the window can read this folder and nothing else beside it', async () => {
  const ask = (path: string, route = 'file') => serve(new Request(`app://bundle/${route}?path=${encodeURIComponent(path)}&fps=30`), dir).then((r) => r.status)
  const own = realpathSync(mkdtempSync(join(tmpdir(), 'charm-serve-'))), secret = join(own, 'secret.txt')
  writeFileSync(secret, 'x')
  mkdirSync(cache, { recursive: true })
  const { folder } = await prepare(film(join(own, 'x.mp4')), { fps: 30 })
  symlinkSync(secret, join(cache, 'link.jpg'))
  expect(await ask(join(folder, 'full/000000.jpg'))).toBe(200)
  expect(await ask(join(cache, '..', own.split('/').at(-1)!, 'secret.txt'))).toBe(403)
  expect(await ask(join(cache, 'link.jpg'))).toBe(403)
  expect(await ask(secret)).toBe(403)
  expect(await ask(join(own, 'x.mp4'), 'frames')).toBe(403)
  expect(await ask(folder, 'list')).toBe(403)
})
