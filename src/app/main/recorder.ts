import { statSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { framesOf, prepare, recordingsIn, tidy } from '../../document/recordings.ts'
import type { Project } from '../../document/schema.ts'
import type { Recordings } from '../bridge.ts'

type Known = { key: string; share: number; error: string | null; folder: string | null; seconds: number | null }
const TELL_EVERY = 200

/** Makes the pictures of the recordings in the open project, one recording at a time, and again when they are gone or a file is replaced. */
export class Recorder {
  #known = new Map<string, Known>()
  #at: { dir: string; project: Project } | null = null
  #stop: { file: string; all: AbortController } | null = null
  #told = 0
  #to: { state(r: Recordings): void; ready(file: string): void }

  constructor(to: { state(r: Recordings): void; ready(file: string): void }) {
    this.#to = to
  }
  /** What the project shows now. Null when none is open. */
  follow(at: { dir: string; project: Project } | null) {
    this.#at = at
    const files = at ? recordingsIn(at.dir, at.project) : [], before = JSON.stringify([...this.#known])
    for (const f of this.#known.keys()) if (!files.includes(f)) this.#known.delete(f)
    for (const file of files) {
      const info = statSync(file, { throwIfNoEntry: false }), key = `${info?.mtimeMs}/${info?.size}/${at!.project.fps}`, old = this.#known.get(file)
      if (!info) this.#known.delete(file)
      else {
        const f = framesOf(file, at!.project.fps)
        if (f) this.#known.set(file, { key, share: 1, error: null, folder: f.folder, seconds: f.seconds })
        else if (old?.key !== key || (old.share === 1 && !old.error)) this.#known.set(file, { key, share: 0, error: null, folder: null, seconds: null })
        else continue
        if (this.#stop?.file === file && old?.key !== key) this.#stop.all.abort()
      }
    }
    if (this.#stop && !this.#known.has(this.#stop.file)) this.#stop.all.abort()
    if (JSON.stringify([...this.#known]) !== before) this.#tell()
    void this.#work()
  }
  #tell() {
    this.#told = Date.now()
    this.#to.state(Object.fromEntries([...this.#known].map(([file, { share, error, folder, seconds }]) => [file, { share, error, folder, seconds }])))
  }
  async #work() {
    const next = [...this.#known].find(([, k]) => k.share < 1 && !k.error)
    if (this.#stop || !next || !this.#at) return
    const [file, own] = next, all = new AbortController(), { fps } = this.#at.project
    this.#stop = { file, all }
    try {
      const f = await prepare(file, { fps, signal: all.signal, onProgress: (x) => {
        // The last step is only done when the pictures have their place.
        own.share = Math.min(0.99, x)
        if (Date.now() - this.#told > TELL_EVERY) this.#tell()
      } })
      Object.assign(own, { share: 1, folder: f.folder, seconds: f.seconds })
      await tidy(undefined, [...this.#known.values()].flatMap((k) => k.folder ?? []))
    } catch (e) {
      if (!all.signal.aborted) Object.assign(own, { error: (e as Error).message })
    }
    this.#stop = null
    this.#tell()
    if (own.share === 1) this.#to.ready(file)
    void this.#work()
  }
  /** One of its pictures could not be found, so all of them are made again. */
  async lost(picture: string) {
    await rm(join(dirname(dirname(picture)), 'meta.json'), { force: true })
    this.follow(this.#at)
  }
}
