import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Project, TextLayer } from '../../src/document/schema.ts'
import { copyClip, grab, launch, type Running } from '../helpers/app.ts'
import { meanDiff } from '../helpers/image.ts'

const SIZE = 1920 * 1080 * 4
let a: Running, folder: string
const open = async (short: boolean) => {
  const dir = copyClip('playful'), file = join(dir, 'project.json')
  if (short) {
    // The talk scene, half a second of it, with everything in it that begins by then.
    const p = JSON.parse(readFileSync(file, 'utf8')) as Project, s = p.scenes[2]!
    writeFileSync(file, JSON.stringify({ ...p, scenes: [{ ...s, duration: 0.5, layers: s.layers.filter((l) => ['blob3', 'bub', 'tail', 'bubble', 't4', 't3'].includes(l.id)).map((l) => ({ ...l, end: undefined })) }] }))
  }
  folder = realpathSync(mkdtempSync(join(tmpdir(), 'tweenhand-out-')))
  a = await launch(dir)
  a.page.setDefaultTimeout(5000)
  await a.app.evaluate(({ dialog }, folder) => void (dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [folder] })) as never), folder)
}
/** Answers the question with the button of this name, and remembers what was asked. */
const answering = (button: string) => a.app.evaluate(({ dialog }, button) => {
  const g = globalThis as unknown as { asked: unknown[] }
  g.asked = []
  dialog.showMessageBox = (async (_w: unknown, o: { buttons: string[]; defaultId: number }) => (g.asked.push(o), { response: o.buttons.indexOf(button) })) as never
}, button)
const asked = () => a.app.evaluate(() => (globalThis as unknown as { asked: { message: string; buttons: string[]; defaultId: number; cancelId: number }[] }).asked)
const panel = () => a.page.locator('.export')
async function start(name: string, how = () => a.page.getByRole('button', { name: 'Export', exact: true }).click()) {
  await how()
  await panel().getByRole('button', { name: 'Choose' }).click()
  await panel().getByTitle(folder).waitFor()
  await panel().getByLabel('Name').fill(name)
  await panel().getByRole('button', { name: 'Export', exact: true }).click()
  await panel().getByRole('progressbar').waitFor()
}
const finished = () => panel().getByRole('button', { name: 'Show in Finder' }).waitFor({ timeout: 20_000 })
const frames = (file: string, want: number[]) => {
  const all = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `select='${want.map((n) => `eq(n,${n})`).join('+')}',scale=in_color_matrix=bt709:in_range=tv:out_range=pc`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1e9 })
  return want.map((_, i) => new Uint8Array(all.subarray(i * SIZE, (i + 1) * SIZE)))
}
const encoders = () => {
  try {
    return execFileSync('pgrep', ['-f', folder], { encoding: 'utf8' }).trim().split('\n').filter((pid) => execFileSync('ps', ['-o', 'comm=', '-p', pid], { encoding: 'utf8' }).includes('ffmpeg'))
  } catch {
    return []
  }
}
// Not a.close(): a running export would ask first. An app that has quit already has no process to ask for.
afterEach(() => {
  try {
    a.app.process().kill('SIGKILL')
  } catch {}
})

test('the video holds the frames the preview shows, and what you edit meanwhile stays out of it', async () => {
  await open(true)
  const before = (await a.saved()), info = () => panel().textContent()
  await start('Talk')
  expect(await info()).toMatch(/of 30/)
  await a.page.evaluate(() => testing.change([{ op: 'setLayer', layer: 't4', set: { text: 'NOPE' } }], 'Text'))
  await finished()
  expect((await a.saved()).scenes[0]!.layers.find((l): l is TextLayer => l.id === 't4')!.text).toBe('NOPE')
  expect(readdirSync(folder)).toEqual(['Talk.mp4'])
  for (const [i, picture] of frames(join(folder, 'Talk.mp4'), [8, 18, 29]).entries()) expect(meanDiff(picture, (await grab(a, [8, 18, 29][i]! / 60, 1, 16, before)).rgba), `picture ${i}`).toBeLessThan(1.5)
  // The same name again is refused, and the video stays.
  const bytes = readFileSync(join(folder, 'Talk.mp4')).length
  await panel().getByRole('button', { name: 'Done' }).click()
  await a.page.getByRole('button', { name: 'Export', exact: true }).click()
  expect(await panel().getByLabel('Name').inputValue()).not.toBe('Talk')
  await panel().getByLabel('Name').fill('Talk')
  await panel().getByRole('button', { name: 'Export', exact: true }).click()
  await panel().getByText(/already exists/).waitFor()
  expect(readFileSync(join(folder, 'Talk.mp4')).length).toBe(bytes)
})
test('a see-through MOV, a GIF and a PNG from the panel', async () => {
  await open(true)
  const again = () => panel().getByRole('button', { name: 'Done' }).click(), kind = (name: string) => () => panel().getByRole('button', { name, exact: true }).click()
  const make = async (name: string, format: string, more: () => Promise<unknown> = async () => {}) => {
    if (!(await panel().isVisible())) await a.page.getByRole('button', { name: 'Export', exact: true }).click()
    await panel().getByRole('button', { name: 'Choose' }).click()
    await panel().getByTitle(folder).waitFor()
    await kind(format)()
    expect(await panel().evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(0)
    await more()
    await panel().getByLabel('Name').fill(name)
    await panel().getByRole('button', { name: 'Export', exact: true }).click()
    await finished()
    await again()
  }
  const show = (file: string, what: string) => execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', what, '-of', 'csv=p=0', join(folder, file)], { encoding: 'utf8' }).trim()
  const bytes = (file: string) => new Uint8Array(execFileSync('ffmpeg', ['-v', 'error', '-i', join(folder, file), '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1e9 }))
  await make('Clear', 'MOV', () => panel().getByRole('switch', { name: 'Transparent background' }).click())
  expect(show('Clear.mov', 'stream=codec_name,nb_read_frames')).toBe('prores,30')
  expect(bytes('Clear.mov')[3]).toBe(0)
  await make('Small', 'GIF', async () => {
    await panel().getByLabel('Width').fill('480')
    await panel().getByLabel('Frames a second').selectOption('10')
  })
  expect(show('Small.gif', 'stream=width,height,nb_read_frames')).toBe('480,270,5')
  await a.page.evaluate(() => testing.set({ t: 0.25 }))
  // It is still on from the MOV, and the panel shows that.
  await make('Still', 'PNG', () => panel().getByRole('switch', { name: 'Transparent background', checked: true }).click())
  expect(meanDiff(bytes('Still.png'), (await grab(a, 0.25, 1, 16)).rgba)).toBe(0)
  expect(readdirSync(folder).sort()).toEqual(['Clear.mov', 'Small.gif', 'Still.png'])
})
test('cancel leaves no file', async () => {
  await open(false)
  await start('Long', () => a.page.keyboard.press('Meta+e'))
  await expect.poll(() => readdirSync(folder).length).toBe(1)
  await panel().getByRole('button', { name: 'Cancel' }).click()
  await panel().getByLabel('Name').waitFor()
  expect(readdirSync(folder)).toEqual([])
  expect(encoders()).toEqual([])
})
test('closing the window during an export asks first, and Keep exporting finishes the video', async () => {
  await open(true)
  await answering('Keep exporting')
  await start('Kept')
  await a.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close())
  await expect.poll(async () => (await asked()).length).toBe(1)
  expect((await asked())[0]).toMatchObject({ message: 'Stop the export?', buttons: ['Keep exporting', 'Stop'], defaultId: 0, cancelId: 0 })
  await finished()
  expect(existsSync(join(folder, 'Kept.mp4'))).toBe(true)
})
test('“Keep exporting” keeps the app open, also when the video is done by then', async () => {
  await open(true)
  await a.app.evaluate(({ dialog }) => void (dialog.showMessageBox = (() => new Promise((done) => setTimeout(() => done({ response: 0 }), 9000))) as never))
  await start('Kept')
  await a.app.evaluate(({ app }) => void setTimeout(() => app.quit(), 0))
  await finished()
  await a.page.waitForTimeout(9500)
  expect(await a.page.locator('.win').count()).toBe(1)
})
test('quitting anyway leaves no partial file and no ffmpeg', async () => {
  await open(false)
  await answering('Stop')
  await start('Gone')
  await expect.poll(() => encoders().length).toBe(1)
  const gone = new Promise((done) => a.app.process().once('exit', done))
  await a.app.evaluate(({ app }) => void setTimeout(() => app.quit(), 0))
  await gone
  expect(readdirSync(folder)).toEqual([])
  expect(encoders()).toEqual([])
})
