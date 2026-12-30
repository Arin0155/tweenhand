import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as wait } from 'node:timers/promises'
import { applyCommands, type Author, type Command } from './commands.ts'
import { type ChangeRequest, type LogEntry, readLog, readRequest, record, replace, revisions, versionText, writeRequest } from './history.ts'
import { migrate, versionOf } from './migrate.ts'
import { ProjectError, parseProject, type Project } from './schema.ts'
import { type Clash, clashes, describeClash, markYours } from './yours.ts'

const BUSY = 5 // SQLite's code for "someone else holds the lock"

export { assetPath } from './paths.ts'

const readText = (dir: string) => readFile(join(dir, 'project.json'), 'utf8').catch(() => {
  throw new ProjectError(`no project.json in ${dir}`)
})
function parseText(dir: string, text: string): Project {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch (e) {
    throw new ProjectError(`project.json is damaged (${(e as Error).message}). Earlier versions are in ${join(dir, 'history')}`)
  }
  return parseProject(migrate(data))
}
export const openProject = async (dir: string): Promise<Project> => parseText(dir, await readText(dir))

/** Runs `job` while no other program changes this project. The system lets go of the lock even if this program dies. */
async function locked<R>(dir: string, job: () => Promise<R>): Promise<R> {
  await mkdir(join(dir, 'history'), { recursive: true })
  const lock = new DatabaseSync(join(dir, 'history', 'lock'), { timeout: 0 }), giveUp = Date.now() + 10_000
  try {
    for (;;) {
      try {
        lock.exec('BEGIN EXCLUSIVE')
        break
      } catch (e) {
        if ((e as { errcode?: number }).errcode !== BUSY) throw e
        if (Date.now() > giveUp) throw new ProjectError('another program has been saving this project for 10 seconds; try again')
        await wait(5)
      }
    }
    return await job()
  } finally {
    lock.close()
  }
}

/** Saves the project and returns the new revision. Call it only inside `locked`. */
async function write(dir: string, text: string, by: LogEntry['by'], label: string): Promise<number> {
  await replace(join(dir, 'project.json'), text)
  return record(dir, text, by, label)
}
const toText = (p: Project) => JSON.stringify(p, null, 2)
export async function saveProject(dir: string, p: Project, label = 'Created'): Promise<void> {
  await locked(dir, () => write(dir, toText(p), 'user', label))
}
/** Puts a new project in a new or empty folder. */
export async function createProject(dir: string, p: Project): Promise<void> {
  const inside = await readdir(dir).catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') return []
    throw err
  })
  if (inside.some((f) => f !== '.DS_Store')) throw new ProjectError(`${dir} is not empty; choose a new folder`)
  await saveProject(dir, p)
}

/** A change by Claude that touches something of yours, or something locked. Nothing was changed. */
export class EditRefused extends ProjectError {
  clashes: Clash[]
  constructor(clashes: Clash[]) {
    const locked = clashes.filter((c) => c.locked)
    super([
      `Nothing was changed. ${locked.length ? 'The user has locked this:' : 'The user has set this by hand:'}`,
      ...(locked.length ? locked : clashes).slice(0, 20).map((c) => `- ${describeClash(c)}`),
      locked.length ? 'Leave it as it is and go on without this change.' : 'The user has been asked whether to allow the whole edit. Go on without it, and do not try another way to make the same change.',
    ].join('\n'))
    this.clashes = clashes
  }
}

/** Steps that undo can go back. Each one holds a whole project. */
const STEPS = 100
type Step = { project: Project; label: string; by: LogEntry['by'] }

export class Session {
  readonly dir: string
  project!: Project
  revision = -1
  /** Every kept version, oldest first. */
  log: LogEntry[] = []
  /** A change by Claude that waits for your answer. */
  request: ChangeRequest | null = null
  #text = ''
  #past: Step[] = []
  #future: Step[] = []
  #queue: Promise<unknown> = Promise.resolve()

  private constructor(dir: string) {
    this.dir = dir
  }
  static async open(dir: string): Promise<Session> {
    const s = new Session(dir)
    await s.refresh()
    return s
  }
  get canUndo() {
    return this.#past.length > 0
  }
  get canRedo() {
    return this.#future.length > 0
  }

  /** Picks up what other programs saved. Says whether anything is new. */
  refresh(): Promise<boolean> {
    return this.#serial(async (changed) => changed)
  }
  async #sync(): Promise<boolean> {
    const { dir } = this, text = await readText(dir), request = await readRequest(dir)
    const asked = request?.id !== this.request?.id
    this.request = request
    let kept = await revisions(dir), newest = kept.at(-1)
    if (text === this.#text && newest === this.revision) return asked

    const project = text === this.#text ? this.project : parseText(dir, text)
    if (newest === undefined || (await versionText(dir, newest)) !== text) {
      await record(dir, text, 'outside', newest === undefined ? 'First version' : 'Changed outside the app')
      kept = await revisions(dir)
      newest = kept.at(-1)!
    }
    this.log = await readLog(dir)
    // Someone may have deleted the folder and started again. Then the steps from before mean nothing.
    const mine = await versionText(dir, this.revision)
    if (mine !== null ? mine !== this.#text : !(this.revision >= 0 && this.revision < kept[0]!)) this.#past = []
    else {
      let before = this.project
      for (const r of kept.filter((r) => r > this.revision)) {
        const entry = this.log.find((x) => x.revision === r)
        this.#step({ project: before, label: entry?.label ?? 'Changed outside the app', by: entry?.by ?? 'outside' })
        before = r === newest ? project : parseText(dir, (await versionText(dir, r))!)
      }
    }
    this.#future = []
    this.project = project
    this.#text = text
    this.revision = newest
    return true
  }
  #step(s: Step) {
    this.#past.push(s)
    if (this.#past.length > STEPS) this.#past.shift()
  }

  edit(cmds: Command[], o: { author: Author; label: string; revision: number | 'latest'; reason?: string }): Promise<void> {
    return this.#serial(async () => {
      if (o.revision !== 'latest' && o.revision !== this.revision) throw new ProjectError(`the project changed; it is now at revision ${this.revision}. Read it again first`)
      const next = applyCommands(this.project, cmds, { by: o.author })
      if (o.author === 'user') return this.#do(markYours(this.project, next), 'user', o.label)
      const found = clashes(this.project, next)
      if (found.length) {
        if (!found.some((c) => c.locked)) await this.#ask({ id: randomUUID(), label: o.label, reason: o.reason ?? '', commands: cmds, clashes: found, at: new Date().toISOString() })
        throw new EditRefused(found)
      }
      await this.#do(next, 'claude', o.label)
    })
  }
  /** Your answer to Claude's request. Allowed changes stay marked as yours. */
  answer(id: string, allow: boolean): Promise<void> {
    return this.#serial(async () => {
      const r = this.request
      if (r?.id !== id) throw new ProjectError('this request is no longer open')
      if (allow) {
        const next = applyCommands(this.project, r.commands, { by: 'claude' }), found = clashes(this.project, next), locked = found.find((c) => c.locked)
        if (locked) throw new ProjectError(`"${locked.name || locked.id}" is locked now. Unlock it first`)
        // You allowed what the card showed. What you did since then was not on it.
        const shown = new Set(r.clashes.map((c) => JSON.stringify(c)))
        if (found.some((c) => !shown.has(JSON.stringify(c)))) return this.#ask({ ...r, id: randomUUID(), clashes: found, again: true })
        await this.#do(next, 'claude', r.label)
      }
      await this.#ask(null)
    })
  }
  /** Brings back an earlier version, as a new one. */
  goTo(revision: number): Promise<void> {
    return this.#serial(async () => {
      const text = await versionText(this.dir, revision)
      if (text === null) throw new ProjectError(`version ${revision} is no longer kept`)
      await this.#do(parseText(this.dir, text), 'user', `Back to: ${this.log.find((x) => x.revision === revision)?.label ?? `version ${revision}`}`)
    })
  }
  undo(): Promise<void> {
    return this.#serial(async () => {
      const last = this.#past.at(-1)
      if (!last) return
      const now = this.project
      await this.#save(last.project, 'user', `Undo: ${last.label}`)
      this.#past.pop()
      this.#future.push({ ...last, project: now })
    })
  }
  redo(): Promise<void> {
    return this.#serial(async () => {
      const next = this.#future.at(-1)
      if (!next) return
      const now = this.project
      await this.#save(next.project, 'user', `Redo: ${next.label}`)
      this.#future.pop()
      this.#step({ ...next, project: now })
    })
  }
  async #ask(r: ChangeRequest | null) {
    await writeRequest(this.dir, r)
    this.request = r
  }
  async #do(next: Project, by: Author, label: string) {
    const before = this.project
    await this.#save(next, by, label)
    this.#step({ project: before, label, by })
    this.#future = []
  }
  async #save(next: Project, by: Author, label: string) {
    const text = toText(next)
    // An older app cannot read what is written now, so the last file that it could read stays.
    if (versionOf(JSON.parse(this.#text)) === 1) await writeFile(join(this.dir, 'history', 'before-version-2.json'), this.#text, { flag: 'wx' }).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'EEXIST') throw e
    })
    this.revision = await write(this.dir, text, by, label)
    this.project = next
    this.#text = text
    this.log = await readLog(this.dir)
  }
  #serial<R>(job: (changed: boolean) => Promise<R>): Promise<R> {
    const run = this.#queue.then(async () => {
      await readText(this.dir) // a folder without a project gets no lock file
      return locked(this.dir, async () => job(await this.#sync()))
    })
    this.#queue = run.catch(() => {})
    return run
  }
}
