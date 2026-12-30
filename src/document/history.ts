import { readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Author, Command } from './commands.ts'
import type { Clash } from './yours.ts'

/*
 * history/ holds every saved version under its revision, the newest one being project.json itself, with a line about each in log.jsonl.
 * When the newest version and project.json differ, project.json was changed by hand, and that change gets a revision of its own.
 */
const KEEP = 50

export type LogEntry = { revision: number; by: Author | 'outside'; label: string; at: string }
/** A change by Claude that waits for your answer. */
export type ChangeRequest = { id: string; label: string; reason: string; commands: Command[]; clashes: Clash[]; at: string; /** You changed more after Claude asked, so it is asked once more. */ again?: boolean }

const folder = (dir: string) => join(dir, 'history')
const fileOf = (dir: string, revision: number) => join(folder(dir), `${String(revision).padStart(8, '0')}.json`)

export async function replace(file: string, text: string) {
  await writeFile(`${file}.tmp`, text)
  await rename(`${file}.tmp`, file)
}
/** The revisions that are kept, oldest first. */
export const revisions = async (dir: string) => (await readdir(folder(dir))).filter((f) => /^\d{8}\.json$/.test(f)).map((f) => Number(f.slice(0, 8))).sort((a, b) => a - b)
export const versionText = (dir: string, revision: number) => readFile(fileOf(dir, revision), 'utf8').catch(() => null)

export async function readLog(dir: string): Promise<LogEntry[]> {
  const text = await readFile(join(folder(dir), 'log.jsonl'), 'utf8').catch(() => '')
  return text.split('\n').flatMap((line) => {
    try {
      const x = JSON.parse(line) as LogEntry
      return typeof x.revision === 'number' ? [x] : []
    } catch {
      return [] // an empty or damaged line
    }
  })
}
/** Keeps a new version. Returns its revision. */
export async function record(dir: string, text: string, by: LogEntry['by'], label: string): Promise<number> {
  const kept = await revisions(dir), revision = (kept.at(-1) ?? -1) + 1, gone = kept.slice(0, Math.max(0, kept.length + 1 - KEEP))
  await replace(fileOf(dir, revision), text)
  for (const old of gone) await rm(fileOf(dir, old))
  const log = (await readLog(dir)).filter((x) => kept.includes(x.revision) && !gone.includes(x.revision))
  await replace(join(folder(dir), 'log.jsonl'), [...log, { revision, by, label, at: new Date().toISOString() }].map((x) => `${JSON.stringify(x)}\n`).join(''))
  return revision
}

const REQUEST = 'request.json'
export async function readRequest(dir: string): Promise<ChangeRequest | null> {
  try {
    return JSON.parse(await readFile(join(folder(dir), REQUEST), 'utf8')) as ChangeRequest
  } catch {
    return null
  }
}
export const writeRequest = (dir: string, r: ChangeRequest | null) =>
  r ? replace(join(folder(dir), REQUEST), JSON.stringify(r, null, 2)) : rm(join(folder(dir), REQUEST), { force: true })
