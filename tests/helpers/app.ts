import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { _electron, type ElectronApplication, type Page } from 'playwright-core'
import type { Project } from '../../src/document/schema.ts'
import { openProject } from '../../src/document/store.ts'

const ROOT = join(import.meta.dirname, '../..')
export type Clip = 'clean' | 'bold' | 'playful'
export type Running = { app: ElectronApplication; page: Page; dir: string; saved(): Promise<Project>; close(): Promise<void> }

export function copyClip(clip: Clip): string {
  const dir = join(realpathSync(mkdtempSync(join(tmpdir(), 'tweenhand-app-'))), clip)
  cpSync(join(ROOT, 'clips', clip), dir, { recursive: true, filter: (f) => basename(f) !== 'history' })
  return dir
}
/** Starts the built app, out of sight, on a project folder or on nothing. */
export async function launch(dir: string | null, size = { width: 1440, height: 900 }): Promise<Running> {
  const app = await _electron.launch({ args: [ROOT, '--testing', `--temp=${tmpdir()}`, ...(dir ? ['--project', dir] : [])] })
  const page = await app.firstWindow()
  page.setDefaultTimeout(10_000)
  await app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0]!.setContentSize(s.width, s.height), size)
  await page.waitForSelector(dir ? '.win' : '.start')
  return { app, page, dir: dir ?? '', saved: () => openProject(dir!), close: () => app.close() }
}
/** Copies clips/<clip> to a temporary folder and opens it. */
export const startApp = (clip: Clip) => launch(copyClip(clip))
/** A frame as the window's own engine draws it on the graphics chip. */
export async function grab(a: Running, t: number, scale: number, blurSamples: number, project?: Project): Promise<{ width: number; height: number; rgba: Uint8Array }> {
  const g = await a.page.evaluate(async ({ project, t, scale, blurSamples }) => {
    const { width, height, rgba } = await testing.grab({ ...(project && { project }), t, scale, blurSamples }), bytes = new Uint8Array(rgba)
    let text = ''
    for (let i = 0; i < bytes.length; i += 30_000) text += String.fromCharCode(...bytes.subarray(i, i + 30_000))
    return { width, height, text }
  }, { project, t, scale, blurSamples })
  return { width: g.width, height: g.height, rgba: new Uint8Array(Buffer.from(g.text, 'latin1')) }
}
const shrunk = (input: Uint8Array, ...from: string[]) => new Uint8Array(execFileSync('ffmpeg', ['-v', 'error', ...from, '-i', '-', '-vf', 'scale=48:27:flags=area', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { input, maxBuffer: 1e8 }))
/** What the preview really shows on the screen, and what the same frame should look like, both 48 by 27 pixels small. */
export async function onScreen(a: Running, t: number): Promise<[seen: Uint8Array, wanted: Uint8Array]> {
  await show(a, t)
  const { width, height, rgba } = await grab(a, t, 1, 1)
  return [shrunk(await a.page.locator('.frame canvas').first().screenshot()), shrunk(rgba, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`)]
}
/** Goes to a time and waits until that frame is on screen. */
export const show = (a: Running, t: number) => a.page.evaluate((t) => testing.show(t), t)
