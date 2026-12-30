import { readdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type { CanvasKit } from 'canvaskit-wasm'
import { framesOf } from '../document/recordings.ts'
import { createEngine, type Engine, type Files } from './skia.ts'

// Not called “require”: the app's build puts one of its own next to it.
const load = createRequire(import.meta.url)

const attempt = <T>(job: () => T, otherwise: T): T => {
  try {
    return job()
  } catch {
    return otherwise
  }
}
const files: Files = {
  read: (path) => attempt(() => readFileSync(path), null),
  stamp: (path) => attempt(() => ((s) => (s.isFile() ? s.mtimeMs : 0))(statSync(path)), 0),
  frames: framesOf,
  list: (folder) => attempt(() => readdirSync(folder), []),
}

/** The engine for programs that run on the processor: Claude's tools, tests and exports from the terminal. */
export async function loadEngine(): Promise<Engine> {
  const file = load.resolve('canvaskit-wasm/full')
  const init = load('canvaskit-wasm/full') as (o: object) => Promise<CanvasKit>
  return createEngine(await init({ locateFile: (f: string) => join(dirname(file), f) }), files, null)
}
