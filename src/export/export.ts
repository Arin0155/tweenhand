import { type ChildProcess, fork } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { openProject } from '../document/store.ts'
import { stop } from '../document/ffmpeg.ts'
import { prepareAll } from '../document/recordings.ts'
import { soundOf } from './sound.ts'
import { formatOf, FORMATS, shotsOf, type Wish } from './format.ts'
import { encodeVideo, type EncodeOptions } from './encode.ts'
import type { Reply } from './worker.ts'

export type ExportOptions = Pick<EncodeOptions, 'signal' | 'onProgress' | 'freeBytes'> & Wish & { blurSamples?: number; workers?: number; /** While the pictures of recordings are made, before the first frame. */ onPreparing?(share: number): void }
const AHEAD = 24

/** Exports from the terminal and for Claude, as the kind of file that the name ends in, on the processor, in several processes at a time. */
export async function exportVideo(dir: string, out: string, o: ExportOptions): Promise<{ path: string; frames: number; seconds: number }> {
  const project = await openProject(dir), { width, height } = project, format = formatOf(out)
  if (!format) throw new Error(`the name has to end in ${FORMATS.map((f) => `.${f}`).join(', ')}`)
  const { gif, fps, frames: total, at, clear, seconds, sound: heard } = shotsOf(project, format, o)

  await prepareAll(dir, project, { signal: o.signal, onProgress: o.onPreparing })
  const sound = heard ? await soundOf(dir, project, total / fps) : null

  type Asked = { resolve(rgba: Uint8Array): void; reject(e: Error): void }
  const workers: ChildProcess[] = [], idle: ChildProcess[] = [], waiting: number[] = [], asked = new Map<number, Asked>()
  let lost: Error | null = null
  const lose = (message: string) => {
    lost ??= new Error(message)
    for (const a of asked.values()) a.reject(lost)
    asked.clear()
  }
  const hand = () => {
    while (idle.length && waiting.length) idle.pop()!.send(waiting.shift()!)
  }
  const begin = () => {
    for (let i = 0; i < Math.min(o.workers ?? 6, total); i++) {
      const w = fork(fileURLToPath(new URL('./worker.ts', import.meta.url)), { serialization: 'advanced', execArgv: [] })
      workers.push(w)
      w.on('message', (r: Reply) => {
        const a = asked.get(r.frame)
        asked.delete(r.frame)
        if ('error' in r) return a?.reject(new Error(`frame ${r.frame}: ${r.error}`))
        a?.resolve(r.rgba)
        idle.push(w)
        hand()
      })
      w.on('error', (e) => lose(`a render process failed: ${e.message}`))
      w.on('exit', (code, sig) => lose(`a render process stopped early (${sig ?? code})`))
      w.send({ dir, project, at, fps, clear, blurSamples: o.blurSamples ?? 16 })
      idle.push(w)
    }
  }
  try {
    const { signal, onProgress, freeBytes } = o
    const r = await encodeVideo({ out, width, height, fps, frames: total, format, clear, gif, sound, signal, onProgress, freeBytes }, (n) => new Promise((resolve, reject) => {
      if (lost) return reject(lost)
      if (!workers.length) begin()
      asked.set(n, { resolve, reject })
      waiting.push(n)
      hand()
    }), AHEAD)
    return { ...r, seconds }
  } finally {
    await Promise.all(workers.map(stop))
  }
}
