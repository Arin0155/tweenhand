import { access } from 'node:fs/promises'
import { join } from 'node:path'
import { type BrowserWindow, dialog, MessageChannelMain, powerSaveBlocker } from 'electron'
import type { Project } from '../../document/schema.ts'
import { prepareAll } from '../../document/recordings.ts'
import { soundOf } from '../../export/sound.ts'
import { type Format, FORMATS, shotsOf, type Wish } from '../../export/format.ts'
import { encodeVideo } from '../../export/encode.ts'
import type { Exporting, Render, Rendered } from '../bridge.ts'

const BLUR = 16
/** How many pictures are on their way at a time. More would only fill the memory. */
const AHEAD = 3
const TELL_EVERY = 200

/** One export at a time. The window draws the pictures in a worker of its own, and this program makes the video of them. */
export class Exporter {
  #job: { stop: AbortController; over: Promise<void>; name: string } | null = null
  #asking: Promise<boolean> | null = null
  #tell: (x: Exporting) => void
  /** The video that was made last. */
  made: string | null = null

  constructor(tell: (x: Exporting) => void) {
    this.#tell = tell
  }
  get running() {
    return this.#job !== null
  }
  start(win: BrowserWindow, dir: string, project: Project, out: string, format: Format, wish: Wish) {
    if (this.#job) throw new Error('an export is running already')
    const { gif, fps, frames: total, at, clear, sound: heard } = shotsOf(project, format, wish), { width, height } = project
    const { port1: port, port2 } = new MessageChannelMain(), stop = new AbortController(), awake = powerSaveBlocker.start('prevent-app-suspension')
    const asked = new Map<number, { resolve(x: Uint8Array): void; reject(e: Error): void }>()
    let lost: Error | null = null
    port.on('message', ({ data }: { data: Rendered }) => {
      const a = asked.get(data.frame)
      asked.delete(data.frame)
      if ('error' in data) a?.reject(new Error(`frame ${data.frame}: ${data.error}`))
      else a?.resolve(data.rgba)
    })
    port.on('close', () => {
      lost = new Error('the pictures for the video stopped coming')
      for (const a of asked.values()) a.reject(lost)
    })
    port.start()
    win.webContents.setBackgroundThrottling(false)
    win.webContents.postMessage('render', { dir, project, blurSamples: BLUR, at, fps, clear } satisfies Render, [port2])

    const since = Date.now()
    let told = 0
    const onProgress = (done: number) => {
      if (Date.now() - told < TELL_EVERY) return
      told = Date.now()
      this.#tell({ done, total, out, since })
    }
    this.#tell({ done: 0, total, out, since })
    const draw = (frame: number) => new Promise<Uint8Array>((resolve, reject) => {
      if (lost) return reject(lost)
      asked.set(frame, { resolve, reject })
      port.postMessage(frame)
    })
    const over = prepareAll(dir, project, { signal: stop.signal, onProgress: (x) => x < 1 && this.#tell({ preparing: x, done: 0, total, out, since }) }).then(() => (heard ? soundOf(dir, project, total / fps) : null)).then((sound) => encodeVideo({ out, width, height, fps, frames: total, format, clear, gif, sound, signal: stop.signal, onProgress }, draw, AHEAD))
      .then((): Exporting => ((this.made = out), { finished: out }), (e: Error): Exporting => (stop.signal.aborted ? null : { error: e.message }))
      .then((end) => {
        port.postMessage('end')
        port.close()
        powerSaveBlocker.stop(awake)
        this.#job = null
        this.#tell(end)
      })
    this.#job = { stop, over, name: out.split('/').at(-1)! }
  }
  /** Stops, and waits until nothing is left of it. */
  async stop() {
    this.#job?.stop.abort()
    await this.#job?.over
  }
  /** Asks before something would end a running export. True when it may go on. */
  mayLeave(win: BrowserWindow): Promise<boolean> {
    if (!this.#job) return Promise.resolve(true)
    const ask = async () => {
      const { response } = await dialog.showMessageBox(win, { type: 'question', message: 'Stop the export?', detail: `“${this.#job?.name}” is not finished. If you stop, what is there of it is deleted.`, buttons: ['Keep exporting', 'Stop'], defaultId: 0, cancelId: 0 })
      if (response === 1) await this.stop()
      return response === 1
    }
    return (this.#asking ??= ask().finally(() => (this.#asking = null)))
  }
}

/** A name that no file in the folder has yet, whatever kind of file it is, without the ending. */
export async function freeName(folder: string, like: string): Promise<string> {
  const name = like.replace(/[/:]/g, '-').replace(/^\.+/, '').trim() || 'Video'
  for (let i = 1; ; i++) {
    const own = i > 1 ? `${name} ${i}` : name
    if (!(await Promise.all(FORMATS.map((f) => access(join(folder, `${own}.${f}`)).then(() => true, () => false)))).includes(true)) return own
  }
}
