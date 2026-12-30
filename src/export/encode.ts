import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { access, readdir, rename, rm } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { SAFE, freeSpace, lacking, needFfmpeg, RESERVE, running, stop } from '../document/ffmpeg.ts'
import { FORMATS, type Format, type Gif, spaceFor } from './format.ts'
import type { Mix } from './sound.ts'

export type EncodeOptions = {
  out: string
  width: number
  height: number
  fps: number
  frames: number
  /** MP4 when left out. */
  format?: Format
  /** The pictures are see-through. For MOV and PNG. */
  clear?: boolean
  gif?: Gif
  sound?: Mix
  signal?: AbortSignal
  onProgress?(done: number, total: number): void
  /** Free space where the video goes. Replaceable for tests. */
  freeBytes?(folder: string): Promise<number>
}
export const exists = (f: string) => access(f).then(() => true, () => false)
/** Deletes what an export of this same video left behind when its program was killed. */
async function clearLeftovers(out: string) {
  const folder = dirname(out), start = `${basename(out)}.partial-`
  for (const f of await readdir(folder)) {
    const pid = f.startsWith(start) && new RegExp(`^(\\d+)\\.(${FORMATS.join('|')})$`).exec(f.slice(start.length))?.[1]
    if (pid && !running(Number(pid))) await rm(join(folder, f), { force: true })
  }
}

const SCALE = 'flags=lanczos+accurate_rnd+full_chroma_int:out_color_matrix=bt709'
const BT709 = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv']
/** How ffmpeg makes each kind of file: what happens to the pictures, and how they and the sound are written. */
const KINDS: Record<Format, (o: EncodeOptions) => { picture: string; write: string[]; sound: string[] }> = {
  mp4: () => ({ picture: `scale=trunc(iw/2)*2:trunc(ih/2)*2:${SCALE}:out_range=tv,format=yuv420p`, write: ['-c:v', 'libx264', '-crf', '14', '-preset', 'slow', ...BT709, '-movflags', '+faststart'], sound: ['-c:a', 'aac', '-b:a', '320k', '-ar', '48000'] }),
  mov: (o) => ({ picture: `scale=${SCALE}:out_range=tv,format=${o.clear ? 'yuva444p10le' : 'yuv444p10le'}`, write: ['-c:v', 'prores_ks', '-profile:v', '4444', '-vendor', 'apl0', ...(o.clear ? ['-alpha_bits', '16'] : []), ...BT709, '-movflags', '+faststart'], sound: ['-c:a', 'pcm_s24le', '-ar', '48000'] }),
  // A palette for each picture, so that ffmpeg never has to hold all of them.
  gif: (o) => ({ picture: `scale=${o.gif!.width}:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=single[colours];[b][colours]paletteuse=new=1`, write: ['-loop', '0'], sound: [] }),
  png: (o) => ({ picture: `format=${o.clear ? 'rgba' : 'rgb24'}`, write: ['-c:v', 'png', '-frames:v', '1', '-update', '1'], sound: [] }),
}

/**
 * Makes a video of the pictures that `frame` gives, each as RGBA bytes. No more than `ahead` of them are asked for at a time.
 * The file gets its name when it is complete. Nothing is left behind when it fails or is cancelled.
 */
export async function encodeVideo(o: EncodeOptions, frame: (n: number) => Promise<Uint8Array>, ahead: number): Promise<{ path: string; frames: number; seconds: number }> {
  const { out, width, height, fps, frames: total, format = 'mp4' } = o, gif = o.gif ?? { width, fps: 15 }, taken = () => new Error(`${out} already exists; choose another name`)
  if (await exists(out)) throw taken()
  const need = spaceFor(format, width, height, total, gif) + RESERVE, free = await (o.freeBytes ?? freeSpace)(dirname(out))
  if (free < need) throw lacking(free, need)
  const program = await needFfmpeg()
  await clearLeftovers(out)
  // From here on nothing is waited for until someone listens to the signal.
  if (o.signal?.aborted) throw new Error('export cancelled')
  const partial = `${out}.partial-${process.pid}.${format}`, kind = KINDS[format]({ ...o, gif })
  const ffmpeg = spawn(program, [
    '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-r', String(fps), '-i', '-',
    ...(o.sound?.inputs.flatMap((f) => [...SAFE, '-i', f]) ?? []),
    '-filter_complex', `[0:v]${kind.picture}[picture]${o.sound ? `;${o.sound.filter}` : ''}`, '-map', '[picture]',
    ...(o.sound ? ['-map', '[sound]', ...kind.sound] : []), ...kind.write, partial,
  ], { stdio: ['pipe', 'ignore', 'pipe'] })
  let complaint = '', over = false

  try {
    await new Promise<void>((resolve, reject) => {
      const ready = new Map<number, Uint8Array>()
      let next = 0, written = 0, writing = false, done = false
      const fail = (e: Error) => ((over = true), reject(e))

      ffmpeg.stderr.on('data', (d) => (complaint = (complaint + d).slice(-2000)))
      ffmpeg.stdin.on('error', () => {}) // the exit below says why
      ffmpeg.on('error', (e) => fail(new Error(`could not start ffmpeg: ${e.message}`)))
      ffmpeg.on('close', (code) => (done && code === 0 ? resolve() : fail(new Error(`ffmpeg stopped (${code}): ${complaint.trim()}`))))
      o.signal?.addEventListener('abort', () => fail(new Error('export cancelled')), { once: true })

      const feed = () => {
        while (!over && next < total && next - written < ahead) {
          const n = next++
          frame(n).then((rgba) => (ready.set(n, rgba), drain())).catch(fail)
        }
      }
      const drain = async () => {
        if (writing) return
        writing = true
        for (let rgba = ready.get(written); rgba && !over; rgba = ready.get(written)) {
          ready.delete(written)
          if (!ffmpeg.stdin.write(rgba)) await once(ffmpeg.stdin, 'drain')
          written++
          o.onProgress?.(written, total)
          feed()
        }
        writing = false
        if (written === total && !done) {
          done = true
          ffmpeg.stdin.end()
        }
      }
      feed()
    })
    if (await exists(out)) throw taken()
    await rename(partial, out)
    return { path: out, frames: total, seconds: total / fps }
  } catch (e) {
    await stop(ffmpeg)
    await rm(partial, { force: true })
    throw e
  }
}
