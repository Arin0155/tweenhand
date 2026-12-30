import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { lstat, mkdir, readdir, rename, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { extname, join } from 'node:path'
import { promisify } from 'node:util'
import type { Frames } from '../engine/skia.ts'
import { freeSpace, lacking, needFfmpeg, RESERVE, running, SAFE, stop } from './ffmpeg.ts'
import { assetPath } from './paths.ts'
import { allLayers, type Project } from './schema.ts'

/*
 * A recording is kept as single pictures, one for each frame of the project, because a video cannot be opened at any place at once.
 * They can always be made again from the file, so they live where macOS keeps such things, not in the project.
 */
export const RECORDINGS = ['.mov', '.mp4', '.m4v', '.webm']
export const recordingsFolder = () => process.env.TWEENHAND_RECORDINGS ?? join(homedir(), 'Library/Caches/Tweenhand/recordings')
const WIDEST = 2560, LONGEST = 600, LARGEST = 2e9, A_SECOND = 7e6, META = 'meta.json'

/** Another file, a changed file or another number of frames a second gets another folder. */
function folderOf(file: string, fps: number): string {
  const s = statSync(file)
  return join(recordingsFolder(), createHash('sha256').update([realpathSync(file), s.size, s.mtimeMs, fps].join('|')).digest('hex').slice(0, 24))
}
/** The pictures of a recording, or null when they are not ready. */
export function framesOf(file: string, fps: number): Frames | null {
  try {
    const folder = folderOf(file, fps)
    return { ...(JSON.parse(readFileSync(join(folder, META), 'utf8')) as Omit<Frames, 'folder'>), folder }
  } catch {
    return null
  }
}
export type Film = { width: number; height: number; seconds: number; hd: boolean }
/** The size of a recording as it is seen, and its length. Refuses what cannot be used, with a reason. */
export async function probe(file: string): Promise<Film> {
  const info = await lstat(file).catch(() => null)
  if (!info) throw new Error(`no file at ${file}`)
  if (!info.isFile() || !RECORDINGS.includes(extname(file).toLowerCase())) throw new Error(`a recording is a ${RECORDINGS.join(', ')} file`)
  if (info.size > LARGEST) throw new Error('the recording is larger than 2 GB')
  const ask = promisify(execFile)(await needFfmpeg('ffprobe'), ['-v', 'error', ...SAFE, '-select_streams', 'v:0', '-show_entries', 'stream=width,height,duration,sample_aspect_ratio,color_space:stream_side_data=rotation:format=duration', '-of', 'json', file], { timeout: 30_000 })
  const { streams: [s], format } = JSON.parse((await ask.catch(() => { throw new Error('the recording cannot be read') })).stdout) as { streams: { width: number; height: number; duration?: string; sample_aspect_ratio?: string; color_space?: string; side_data_list?: { rotation?: number }[] }[]; format: { duration?: string } }
  if (!s) throw new Error('the recording has no picture')
  const seconds = Number(s.duration ?? format.duration ?? 0), [a, b] = (s.sample_aspect_ratio ?? '1:1').split(':').map(Number), wide = s.width * (a && b ? a / b : 1), onSide = Math.abs(s.side_data_list?.find((x) => x.rotation !== undefined)?.rotation ?? 0) % 180 === 90
  if (!(seconds > 0)) throw new Error('the recording does not say how long it is. Save it again as .mp4 first')
  if (seconds > LONGEST) throw new Error('the recording is longer than 10 minutes. Cut it first')
  const [w, h] = onSide ? [s.height, wide] : [wide, s.height]
  // HD film without a note about its colours means what HD always does.
  return { width: Math.round(w), height: Math.round(h), seconds, hd: (s.color_space ?? 'unknown') === 'unknown' && s.height > 576 }
}

type Wish = { fps: number; signal?: AbortSignal; onProgress?(share: number): void; freeBytes?(folder: string): Promise<number> }
type Job = { made: Promise<Frames>; listeners: Set<(share: number) => void>; stop: AbortController; waiting: number }
const jobs = new Map<string, Job>()
/** Makes the pictures of a recording unless they are there. Those who ask for the same at once share the work. */
export async function prepare(file: string, o: Wish): Promise<Frames> {
  if (o.signal?.aborted) throw new Error('cancelled')
  const ready = framesOf(file, o.fps)
  if (ready && (await whole(ready))) {
    const now = new Date()
    await utimes(join(ready.folder, META), now, now).catch(() => {})
    o.onProgress?.(1)
    return ready
  }
  const film = await probe(file), folder = folderOf(file, o.fps)
  // Reading the file took a moment.
  if (o.signal?.aborted) throw new Error('cancelled')
  let job = jobs.get(folder)
  if (!job) {
    const listeners: Job['listeners'] = new Set(), stop = new AbortController()
    job = { listeners, stop, waiting: 0, made: make(file, film, folder, o, stop.signal, (x) => { for (const l of listeners) l(x) }).finally(() => jobs.delete(folder)) }
    jobs.set(folder, job)
  }
  const { made, listeners, stop } = job, mine = (x: number) => o.onProgress?.(x)
  listeners.add(mine)
  job.waiting++
  // The work ends only when nobody waits for it any more.
  const leave = () => --job.waiting === 0 && stop.abort()
  o.signal?.addEventListener('abort', leave, { once: true })
  try {
    return await made
  } finally {
    o.signal?.removeEventListener('abort', leave)
    listeners.delete(mine)
  }
}
/** macOS may empty a part of the folder. */
const whole = async (f: Frames) => (await Promise.all(['full', 'half'].map((x) => readdir(join(f.folder, x)).then((l) => l.length, () => 0)))).every((n) => n === f.count)

async function make(file: string, film: Film, folder: string, o: Wish, signal: AbortSignal, tell: (share: number) => void): Promise<Frames> {
  const root = recordingsFolder(), k = Math.min(1, WIDEST / film.width), width = Math.max(1, Math.round(film.width * k)), height = Math.max(1, Math.round(film.height * k)), half = [width, height].map((n) => Math.ceil(n / 2))
  await mkdir(root, { recursive: true })
  const need = film.seconds * A_SECOND + RESERVE, free = await (o.freeBytes ?? freeSpace)(root)
  if (free < need) throw lacking(free, need)
  const program = await needFfmpeg(), partial = `${folder}.partial-${process.pid}`
  if (signal.aborted) throw new Error('cancelled')
  try {
    await rm(partial, { recursive: true, force: true })
    for (const x of ['full', 'half']) await mkdir(join(partial, x), { recursive: true })
    const picture = (w: number, h: number) => `scale=${w}:${h}:flags=bicubic+accurate_rnd:${film.hd ? 'in_color_matrix=bt709:' : ''}out_color_matrix=bt601:out_range=pc,setsar=1,format=yuvj420p`
    const ffmpeg = spawn(program, [
      '-v', 'error', '-nostdin', '-progress', 'pipe:1', ...SAFE, '-i', file, '-an',
      '-filter_complex', `[0:v:0]fps=${o.fps}:start_time=0,split[a][b];[a]${picture(width, height)}[full];[b]${picture(half[0]!, half[1]!)}[half]`,
      ...['full', 'half'].flatMap((x) => ['-map', `[${x}]`, '-c:v', 'mjpeg', '-q:v', '2', '-start_number', '0', '-f', 'image2', join(partial, x, '%06d.jpg')]),
    ], { stdio: ['ignore', 'pipe', 'pipe'] })
    let complaint = ''
    ffmpeg.stderr.on('data', (d) => (complaint = (complaint + d).slice(-500)))
    ffmpeg.stdout.on('data', (d) => { const n = /out_time_us=(\d+)/.exec(String(d)); if (n) tell(Math.min(0.99, Number(n[1]) / 1e6 / film.seconds)) })
    const halt = () => void stop(ffmpeg)
    signal.addEventListener('abort', halt, { once: true })
    await new Promise<void>((done, fail) => {
      ffmpeg.on('error', (e) => fail(new Error(`could not start ffmpeg: ${e.message}`)))
      ffmpeg.on('close', (code) => (signal.aborted ? fail(new Error('cancelled')) : code === 0 ? done() : fail(new Error(`the recording cannot be read: ${complaint.trim()}`))))
    }).finally(() => signal.removeEventListener('abort', halt))
    const count = Math.min(...(await Promise.all(['full', 'half'].map((x) => readdir(join(partial, x))))).map((l) => l.length))
    if (!count) throw new Error('the recording has no picture')
    const meta = { fps: o.fps, count, width, height, seconds: film.seconds }
    await writeFile(join(partial, META), JSON.stringify(meta))
    // One that lost pictures, or that another program has just made.
    await rm(folder, { recursive: true, force: true })
    await rename(partial, folder).catch(async (e) => { if (!(await stat(join(folder, META)).catch(() => null))) throw e })
    tell(1)
    return { ...meta, folder }
  } finally {
    await rm(partial, { recursive: true, force: true })
  }
}

/** Every recording that a project shows, as full paths. */
export const recordingsIn = (dir: string, p: Project): string[] => [...new Set(allLayers(p).flatMap((l) => {
  if (l.type !== 'recording') return []
  try {
    return [assetPath(dir, l.asset)]
  } catch {
    return []
  }
}))]
/** Makes the pictures of all recordings of a project. Files that are missing are left to the warning that they get anyway. */
export async function prepareAll(dir: string, p: Project, o: Omit<Wish, 'fps'> = {}): Promise<void> {
  const files: string[] = []
  for (const f of recordingsIn(dir, p)) if (await stat(f).catch(() => null)) files.push(f)
  const made: string[] = []
  for (const [i, f] of files.entries()) made.push((await prepare(f, { ...o, fps: p.fps, onProgress: (x) => o.onProgress?.((i + x) / files.length) })).folder)
  if (made.length) await tidy(undefined, made)
}

/** Deletes the pictures that were not used for longest when there are too many, and what a program left that was stopped. */
export async function tidy(limit = 4e9, inUse: string[] = []): Promise<void> {
  const root = recordingsFolder(), all: { folder: string; size: number; used: number }[] = []
  for (const name of await readdir(root).catch(() => [])) {
    const folder = join(root, name), pid = /\.partial-(\d+)$/.exec(name)?.[1]
    if (pid) { if (!running(Number(pid))) await rm(folder, { recursive: true, force: true }); continue }
    let size = 0
    for (const x of ['full', 'half']) {
      // Pictures of one film are about the same size, so a few tell enough.
      const list = await readdir(join(folder, x)).catch(() => []), some = list.filter((_, i) => i % Math.ceil(list.length / 50) === 0), sizes = await Promise.all(some.map((f) => stat(join(folder, x, f)).then((s) => s.size, () => 0)))
      size += (sizes.reduce((a, b) => a + b, 0) / Math.max(1, sizes.length)) * list.length
    }
    all.push({ folder, size, used: (await stat(join(folder, META)).catch(() => null))?.mtimeMs ?? 0 })
  }
  let total = all.reduce((n, x) => n + x.size, 0)
  for (const x of all.sort((a, b) => a.used - b.used)) {
    if (total <= limit) break
    if (inUse.includes(x.folder)) continue
    await rm(x.folder, { recursive: true, force: true })
    total -= x.size
  }
}
