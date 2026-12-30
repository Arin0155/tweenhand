import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import type { Project } from '../../src/document/schema.ts'
import { saveProject } from '../../src/document/store.ts'
import { renderFrame } from '../../src/engine/render.ts'
import { exportVideo } from '../../src/export/export.ts'
import { box, meanDiff, scene, testEngine } from '../helpers/image.ts'

const project = async (p: Project) => {
  const dir = await mkdtemp(join(tmpdir(), 'charm-'))
  await saveProject(dir, p)
  return dir
}
/** Every frame has its own grey, so order mistakes show. */
const greys = (frames = 30) => scene([box('#000000', { width: 160, height: 120, transform: { opacity: 1 }, fill: { kind: 'solid', color: { keys: [{ t: 0, v: '#202020', ease: 'linear' }, { t: frames / 30, v: '#ffffff', ease: 'linear' }] } } })], { width: 160, height: 120, duration: frames / 30 })
const decode = (file: string) => execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', 'scale=in_color_matrix=bt709:in_range=tv:out_range=pc', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1e9 })
const files = async (dir: string) => (await readdir(dir)).filter((f) => f.includes('.mp4'))
const children = () => {
  try {
    return execFileSync('pgrep', ['-P', String(process.pid), '-f', 'worker.ts|ffmpeg'], { encoding: 'utf8' }).trim().split('\n').map(Number)
  } catch {
    return []
  }
}

test('a 1 second 30 fps project gives 30 frames at the project size', async () => {
  const dir = await project(greys()), out = join(dir, 'a.mp4'), seen: number[] = []
  const r = await exportVideo(dir, out, { workers: 3, blurSamples: 1, onProgress: (n) => seen.push(n) })
  expect(r).toEqual({ path: out, frames: 30, seconds: 1 })
  const info = execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=width,height,nb_read_frames,r_frame_rate,pix_fmt,color_space', '-of', 'json', out], { encoding: 'utf8' })
  expect(JSON.parse(info).streams[0]).toMatchObject({ width: 160, height: 120, nb_read_frames: '30', r_frame_rate: '30/1', pix_fmt: 'yuv420p', color_space: 'bt709' })
  expect(seen.at(-1)).toBe(30)
  expect(await files(dir)).toEqual(['a.mp4'])
})
test('frames stay in order, and decoded frames match renderFrame', async () => {
  const p = greys(), dir = await project(p), out = join(dir, 'a.mp4'), size = 160 * 120 * 4
  await exportVideo(dir, out, { workers: 4, blurSamples: 1 })
  const all = decode(out), levels = Array.from({ length: 30 }, (_, i) => all[i * size]!)
  expect(levels).toEqual([...levels].sort((a, b) => a - b))
  expect(new Set(levels).size).toBe(30)
  expect(meanDiff(new Uint8Array(all.subarray(10 * size, 11 * size)), renderFrame(await testEngine(), dir, p, 10 / 30))).toBeLessThan(3)
})
test('odd sizes still export', async () => {
  const dir = await project(scene([box('#ff0000')], { width: 101, height: 75, duration: 0.1 }))
  expect((await exportVideo(dir, join(dir, 'a.mp4'), { workers: 1, blurSamples: 1 })).frames).toBe(3)
})
test('cancelling leaves no output, temporary file or process', async () => {
  const dir = await project(greys(300)), stop = new AbortController()
  const job = exportVideo(dir, join(dir, 'a.mp4'), { workers: 2, blurSamples: 1, signal: stop.signal, onProgress: (n) => n === 5 && stop.abort() })
  await expect(job).rejects.toThrow(/cancel/)
  expect(await files(dir)).toEqual([])
  expect(children()).toEqual([])
})
test('an existing file is refused and keeps its bytes', async () => {
  const dir = await project(greys(3)), out = join(dir, 'a.mp4')
  await writeFile(out, 'mine')
  await expect(exportVideo(dir, out, {})).rejects.toThrow(/already exists/)
  expect(await readFile(out, 'utf8')).toBe('mine')
})
test('a failing frame rejects with its number and stops ffmpeg', async () => {
  const p = scene([{ type: 'image', asset: '../outside.png', start: 0.5 }], { duration: 1 })
  const dir = await project(p)
  await expect(exportVideo(dir, join(dir, 'a.mp4'), { workers: 2, blurSamples: 1 })).rejects.toThrow(/frame 1[5-9].*outside/)
  expect(await files(dir)).toEqual([])
  expect(children()).toEqual([])
})
test('a worker that dies rejects instead of hanging', async () => {
  const dir = await project(greys(300))
  const job = exportVideo(dir, join(dir, 'a.mp4'), { workers: 2, blurSamples: 1, onProgress: (n) => n === 3 && process.kill(children()[1]!, 'SIGKILL') })
  await expect(job).rejects.toThrow(/stopped|ffmpeg/)
  expect(await files(dir)).toEqual([])
  expect(children()).toEqual([])
})
test('too little free disk space is refused before rendering', async () => {
  const dir = await project(greys(3)), seen: number[] = []
  await expect(exportVideo(dir, join(dir, 'a.mp4'), { freeBytes: async () => 1e6, onProgress: (n) => seen.push(n) })).rejects.toThrow(/disk space/)
  expect(seen).toEqual([])
})
test('an empty project is refused', async () => {
  const dir = await project({ ...greys(3), scenes: [] })
  await expect(exportVideo(dir, join(dir, 'a.mp4'), {})).rejects.toThrow(/no scenes/)
})
const until = async (ok: () => Promise<boolean>) => {
  while (!(await ok())) await new Promise((r) => setTimeout(r, 20))
}
const ROOT = join(import.meta.dirname, '../..')
test('Ctrl-C during an export from the terminal leaves no file behind', async () => {
  const dir = await project(greys(3000)), out = join(dir, 'a.mp4')
  // Its own process group, so that the signal reaches the render processes and ffmpeg too, as in a terminal.
  const run = spawn(process.execPath, [join(ROOT, 'scripts/call.ts'), 'export', JSON.stringify({ dir, out })], { detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let said = ''
  run.stderr.on('data', (d) => (said += d))
  const gone = once(run, 'exit')
  await until(async () => said.includes('60 of 3000'))
  process.kill(-run.pid!, 'SIGINT')
  expect((await gone)[0]).toBe(1)
  expect(await files(dir)).toEqual([])
  expect(said).not.toMatch(/ERR_|at .*\.ts:/)
})
test('closing Claude during an export leaves no file and no process behind', async () => {
  const dir = await project(greys(3000)), client = new Client({ name: 'test', version: '1' })
  const link = new StdioClientTransport({ command: process.execPath, args: [join(ROOT, 'src/claude/server.ts')], stderr: 'ignore' })
  await client.connect(link)
  const pid = link.pid!
  client.callTool({ name: 'export', arguments: { dir, out: join(dir, 'a.mp4') } }).catch(() => {})
  await until(async () => (await files(dir)).length > 0)
  await client.close()
  await until(async () => {
    try {
      return !process.kill(pid, 0)
    } catch {
      return true
    }
  })
  expect(await files(dir)).toEqual([])
})
test('the next export clears away what a killed one left, and nothing else', async () => {
  const dir = await project(greys(3)), out = join(dir, 'a.mp4'), dead = 99_999_999
  for (const f of [`a.mp4.partial-${dead}.mp4`, `b.mp4.partial-${dead}.mp4`, 'a.mp4.partial-1.mp4', 'a.mp4.partial-mine.mp4']) await writeFile(join(dir, f), 'x')
  await exportVideo(dir, out, { workers: 1, blurSamples: 1 })
  expect((await files(dir)).sort()).toEqual(['a.mp4', 'a.mp4.partial-1.mp4', 'a.mp4.partial-mine.mp4', `b.mp4.partial-${dead}.mp4`])
})
