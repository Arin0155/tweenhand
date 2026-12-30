import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Project } from '../../src/document/schema.ts'
import { saveProject } from '../../src/document/store.ts'
import { renderFrame } from '../../src/engine/render.ts'
import { encodeVideo } from '../../src/export/encode.ts'
import { exportVideo } from '../../src/export/export.ts'
import { FORMATS } from '../../src/export/format.ts'
import { box, maxDiff, pixel, scene, testEngine } from '../helpers/image.ts'

const project = async (p: Project) => {
  const dir = mkdtempSync(join(tmpdir(), 'charm-format-'))
  await saveProject(dir, p)
  return dir
}
const slide = (more: object = {}) => box('#ffffff', { width: 60, height: 60, transform: { x: { keys: [{ t: 0, v: -80, ease: 'linear' }, { t: 2, v: 80, ease: 'linear' }] } }, ...more })
const pictures = (file: string, w: number, h: number) => {
  const all = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { maxBuffer: 1e9 }), size = w * h * 4
  return Array.from({ length: all.length / size }, (_, i) => new Uint8Array(all.subarray(i * size, (i + 1) * size)))
}
const probe = (file: string, show: string) => execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', show, '-of', 'default=nk=1:nw=1', file], { encoding: 'utf8' }).trim().split('\n')
const left = (dir: string) => readdirSync(dir).filter((f) => /\.(mp4|mov|gif|png)/.test(f))

test('a half see-through red comes back from the MOV as it was', async () => {
  const dir = await project(scene([box('#ff0000', { width: 60, height: 60, transform: { opacity: 0.5 } })], { width: 160, height: 120, duration: 0.2 })), out = join(dir, 'a.mov')
  await exportVideo(dir, out, { workers: 1, clear: true })
  const all = pictures(out, 160, 120), [r, g, b] = pixel(all[2]!, 160, 80, 60), alpha = (x: number, y: number) => all[2]![(y * 160 + x) * 4 + 3]!
  expect(all.length).toBe(6)
  expect(Math.abs(alpha(80, 60) - 128)).toBeLessThanOrEqual(2)
  expect(r).toBeGreaterThanOrEqual(252)
  expect(Math.max(g!, b!)).toBeLessThanOrEqual(3)
  expect(alpha(5, 5)).toBe(0)
  expect(probe(out, 'stream=codec_name,profile')).toEqual(['prores', '4444'])
})
test('a MOV that is not see-through has the background', async () => {
  const dir = await project(scene([], { width: 160, height: 120, duration: 0.1, scene: { background: { kind: 'solid', color: '#3060c0' } } })), out = join(dir, 'a.mov')
  await exportVideo(dir, out, { workers: 1 })
  const f = pictures(out, 160, 120)[0]!
  pixel(f, 160, 80, 60).forEach((v, i) => expect(Math.abs(v - [0x30, 0x60, 0xc0][i]!)).toBeLessThanOrEqual(3))
  expect(f[3]).toBe(255)
})
test('a GIF has the asked size, rate and length, and loops', async () => {
  const dir = await project(scene([slide()], { width: 1280, height: 720, duration: 2 })), out = join(dir, 'a.gif'), seen: number[] = []
  const r = await exportVideo(dir, out, { workers: 4, blurSamples: 1, onProgress: (_n, total) => seen.push(total) })
  expect(r).toMatchObject({ frames: 30, seconds: 2 })
  expect(new Set(seen)).toEqual(new Set([30]))
  expect(probe(out, 'stream=width,height,nb_read_frames')).toEqual(['960', '540', '30'])
  expect(Math.abs(Number(probe(out, 'format=duration')[0]) - 2)).toBeLessThan(0.05)
  // The note that makes a GIF loop, and how often: 0 is for ever.
  const bytes = readFileSync(out), at = bytes.indexOf('NETSCAPE2.0')
  expect(at).toBeGreaterThan(0)
  expect(bytes.readUInt16LE(at + 13)).toBe(0)
})
test('a GIF is never larger than the video, and its pictures are those of their time', async () => {
  const p = scene([slide()], { width: 320, height: 240, duration: 1 }), dir = await project(p), out = join(dir, 'a.gif')
  await exportVideo(dir, out, { workers: 2, blurSamples: 1, gif: { width: 960, fps: 10 } })
  const all = pictures(out, 320, 240), e = await testEngine()
  expect(all.length).toBe(10)
  expect(maxDiff(all[7]!, renderFrame(e, dir, p, 0.7))).toBeLessThan(40)
})
test('a PNG equals renderFrame at 16 samples', async () => {
  const p = scene([slide()], { width: 160, height: 120, scene: { background: { kind: 'solid', color: '#203040' } } }), dir = await project(p), e = await testEngine()
  await exportVideo(dir, join(dir, 'a.png'), { at: 0.5 })
  await exportVideo(dir, join(dir, 'b.png'), { at: 0.5, clear: true })
  expect(maxDiff(pictures(join(dir, 'a.png'), 160, 120)[0]!, renderFrame(e, dir, p, 0.5, { blurSamples: 16 }))).toBe(0)
  expect(maxDiff(pictures(join(dir, 'b.png'), 160, 120)[0]!, renderFrame(e, dir, p, 0.5, { blurSamples: 16, clear: true }))).toBe(0)
})
test('the MOV has the sound, the GIF has none', async () => {
  const p = scene([slide()], { width: 160, height: 120, duration: 0.5 }), dir = await project({ ...p, audio: { music: { id: 'm', name: '', asset: 'a.wav', at: 0, from: 0, duration: null, volume: 1, fadeIn: 0, fadeOut: 0, yours: [] }, sounds: [] } })
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=440:d=1', join(dir, 'a.wav')])
  for (const f of ['a.mov', 'a.gif']) await exportVideo(dir, join(dir, f), { workers: 1, blurSamples: 1 })
  await exportVideo(dir, join(dir, 'quiet.mp4'), { workers: 1, blurSamples: 1, silent: true })
  expect(probe(join(dir, 'a.mov'), 'stream=codec_type')).toEqual(['video', 'audio'])
  expect(probe(join(dir, 'a.gif'), 'stream=codec_type')).toEqual(['video'])
  expect(probe(join(dir, 'quiet.mp4'), 'stream=codec_type')).toEqual(['video'])
})
test('an MP4 and a GIF cannot be see-through', async () => {
  const dir = await project(scene([slide()], { duration: 0.1 }))
  for (const f of ['a.mp4', 'a.gif']) await expect(exportVideo(dir, join(dir, f), { clear: true })).rejects.toThrow(/see-through/)
  expect(left(dir)).toEqual([])
})
test.each(FORMATS)('%s: cancelling leaves nothing, an existing file stays', async (format) => {
  const dir = await project(scene([slide()], { width: 160, height: 120, duration: 2 })), out = join(dir, `a.${format}`), stop = new AbortController()
  const wait = async () => (setTimeout(() => stop.abort(), 30), await new Promise((r) => setTimeout(r, 200)), new Uint8Array(160 * 120 * 4))
  await expect(encodeVideo({ out, format, width: 160, height: 120, fps: 30, frames: format === 'png' ? 1 : 30, signal: stop.signal }, wait, 3)).rejects.toThrow(/cancel/)
  expect(left(dir)).toEqual([])
  writeFileSync(out, 'mine')
  await expect(exportVideo(dir, out, { workers: 1 })).rejects.toThrow(/already exists/)
  expect(readFileSync(out, 'utf8')).toBe('mine')
})
test('Cancel in the first instant is not missed', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'charm-now-'))
  // Whatever the program is waiting for at that moment.
  for (let turns = 0; turns < 25; turns++) {
    const stop = new AbortController(), job = encodeVideo({ out: join(dir, 'a.mp4'), format: 'mp4', width: 32, height: 32, fps: 30, frames: 3, signal: stop.signal }, async () => new Uint8Array(32 * 32 * 4), 3).then(() => 'made', (e: Error) => e.message)
    for (let i = 0; i < turns; i++) await new Promise((r) => setImmediate(r))
    stop.abort()
    expect(await job, `after ${turns} turns`).toBe('export cancelled')
  }
  expect(left(dir)).toEqual([])
}, 20_000)
