import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { applyCommands } from '../../src/document/commands.ts'
import { newProject } from '../../src/document/schema.ts'
import { readSvg, svgCommands } from '../../src/document/svg.ts'
import { mover } from '../../src/engine/skia.ts'
import { encodePng } from '../../src/engine/skia.ts'
import { grab, type Running, startApp } from '../helpers/app.ts'
import { meanDiff, testEngine } from '../helpers/image.ts'

const FOLDER = join(import.meta.dirname, '../fixtures/svg'), e = await testEngine()
let a: Running
beforeAll(async () => { a = await startApp('playful') })
afterAll(() => a.close())

test.each(readdirSync(FOLDER))('%s looks like it does in a browser', async (name) => {
  const text = readFileSync(join(FOLDER, name), 'utf8'), r = readSvg(text, mover(e.ck)), width = Math.round(r.width), height = Math.round(r.height)
  const theirs = await a.page.evaluate(async ({ text, width, height }) => {
    const img = new Image()
    img.src = `data:image/svg+xml,${encodeURIComponent(text)}`
    await img.decode()
    const c = new OffscreenCanvas(width, height).getContext('2d')!
    c.fillStyle = '#eee'
    c.fillRect(0, 0, width, height)
    c.drawImage(img, 0, 0, width, height)
    return [...c.getImageData(0, 0, width, height).data]
  }, { text, width, height })
  const p = applyCommands(newProject({ name: 'T', width, height, fps: 30 }), [{ op: 'addScene', scene: { id: 's', duration: 1, background: { kind: 'solid', color: '#eeeeee' } } }])
  // On its own size, not on the share of the frame that an import takes.
  const { commands, id } = svgCommands(p, 's', r, name), ours = (await grab(a, 0, 1, 1, applyCommands(p, [...commands, { op: 'setLayer', layer: id, set: { transform: { scaleX: 1, scaleY: 1 } } }]))).rgba
  if (process.env.SHOTS) for (const [who, px] of [['ours', ours], ['theirs', Uint8Array.from(theirs)]] as const) writeFileSync(join(process.env.SHOTS, `svg-${name}-${who}.png`), encodePng(e, px, width, height))
  expect(r.leftOut).toEqual([])
  expect(meanDiff(ours, Uint8Array.from(theirs))).toBeLessThan(2)
})
test('colour names mean what they mean in a browser', async () => {
  const names = /new Map\(\('(.*?)'\)/.exec(readFileSync(join(import.meta.dirname, '../../src/document/svg.ts'), 'utf8'))![1]!.split(' ').filter((_, i) => i % 2 === 0)
  const theirs = await a.page.evaluate((names) => {
    const c = new OffscreenCanvas(1, 1).getContext('2d')!
    return names.map((n) => ((c.fillStyle = '#010203'), (c.fillStyle = n), c.fillStyle))
  }, names)
  const ours = names.map((n) => (readSvg(`<svg><circle r="4" fill="${n}"/></svg>`, mover(e.ck)).layers[1] as { fill: { color: string } }).fill.color)
  expect([names.length, ours]).toEqual([148, theirs])
})
test('an SVG file becomes shapes in a group, and can be placed again from the library', async () => {
  const revision = () => a.page.evaluate(() => testing.get().shared!.revision), saving = async (job: () => Promise<unknown>) => {
    const before = await revision()
    await job()
    await a.page.waitForFunction((n) => testing.get().shared!.revision > n, before)
  }
  const asked = a.page.waitForEvent('filechooser')
  await a.page.locator('.tools').getByRole('button', { name: 'Picture' }).click()
  await saving(async () => (await asked).setFiles(join(FOLDER, 'mark.svg')))
  const layers = async () => (await a.saved()).scenes[0]!.layers, now = await layers(), g = now.findLast((l) => l.type === 'group')!
  expect(g).toMatchObject({ name: 'mark', transform: { x: 0, y: 0 } })
  expect(now.filter((l) => l.parent === g.id).map((l) => l.name)).toEqual(['Plate', 'Wave'])
  expect(await a.page.evaluate(() => testing.get().selection)).toEqual([g.id])
  await a.page.locator('.lib').getByRole('tab', { name: 'Files' }).click()
  const card = a.page.locator('.lib .card').filter({ hasText: 'mark.svg' })
  await a.page.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>('.lib .card img')].some((i) => i.src.includes('mark.svg') && i.naturalWidth > 0))
  await saving(() => card.dblclick())
  expect((await layers()).filter((l) => l.type === 'group' && l.name === 'mark')).toHaveLength(2)
})
