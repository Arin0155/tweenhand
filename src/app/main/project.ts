import { type FSWatcher, watch } from 'node:fs'
import { join } from 'node:path'
import type { Command } from '../../document/commands.ts'
import { Session } from '../../document/store.ts'
import type { Shared } from '../bridge.ts'

type Told = { shared(s: Shared): void; changed(paths: string[]): void }
const FILES = /^(effects|assets)(\/|$)/
const isOurs = (name: string) => !name.endsWith('.tmp') && (name === 'project.json' || name === 'history/request.json' || FILES.test(name))

/** The project that is open in the window. Changes by other programs, such as Claude, arrive by themselves. */
export class Open {
  #session: Session
  #to: Told
  #problem: string | null = null
  #watcher: FSWatcher
  #seen = new Set<string>()
  /** macOS starts to watch a moment after it is asked, and says nothing about what changed until then. */
  #again = setInterval(() => void this.#look(), 2000)

  private constructor(session: Session, to: Told) {
    this.#session = session
    this.#to = to
    this.#watcher = watch(session.dir, { recursive: true }, (_event, name) => {
      if (name === null || !isOurs(name)) return
      if (this.#seen.size === 0) setTimeout(() => void this.#look(), 50) // one save touches several files
      this.#seen.add(name)
    })
    this.#watcher.on('error', (e) => this.#trouble(e))
  }
  static async open(dir: string, to: Told): Promise<Open> {
    return new Open(await Session.open(dir), to)
  }
  close() {
    this.#watcher.close()
    clearInterval(this.#again)
    this.#to = { shared() {}, changed() {} } // a look at the files may still be under way
  }
  get dir() {
    return this.#session.dir
  }
  shared(): Shared {
    const { dir, project, revision, canUndo, canRedo, log, request } = this.#session
    return { dir, project, revision, canUndo, canRedo, log, request, problem: this.#problem }
  }
  #trouble(e: unknown) {
    const { message } = e as Error
    if (message === this.#problem) return
    this.#problem = message
    this.#to.shared(this.shared())
  }
  async #look() {
    const files = [...this.#seen].filter((f) => FILES.test(f)).map((f) => join(this.dir, f))
    this.#seen.clear()
    if (files.length) this.#to.changed(files)
    try {
      const fresh = await this.#session.refresh()
      if (!fresh && !this.#problem) return
      this.#problem = null
      this.#to.shared(this.shared())
    } catch (e) {
      this.#trouble(e)
    }
  }
  async #then(job: Promise<void>) {
    await job
    this.#problem = null
    this.#to.shared(this.shared())
  }
  edit = (commands: Command[], label: string) => this.#then(this.#session.edit(commands, { author: 'user', label, revision: 'latest' }))
  undo = () => this.#then(this.#session.undo())
  redo = () => this.#then(this.#session.redo())
  goTo = (revision: number) => this.#then(this.#session.goTo(revision))
  answer = (id: string, allow: boolean) => this.#then(this.#session.answer(id, allow))
}
