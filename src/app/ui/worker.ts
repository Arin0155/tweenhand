import type { CatalogEntry } from '../../catalog/index.ts'
import type { Project } from '../../document/schema.ts'
import type { FromWorker, Grab, Render, ToWorker } from '../bridge.ts'

type Drawn = Extract<FromWorker, { type: 'drawn' }>
type Grabbed = Extract<FromWorker, { type: 'grabbed' }>

let worker: Worker | null = null, next = 0
/** Messages for a worker that is still loading. */
let waiting: ToWorker[] | null = null
const asked = new Map<number, { resolve(g: never): void; reject(e: Error): void }>()
const drawn = new Set<(d: Drawn) => void>()
export const onDrawn = (l: (d: Drawn) => void) => (drawn.add(l), () => void drawn.delete(l))

/** Starts the worker that draws. A canvas can be handed over only once, so each start needs a new one. */
export function startWorker(canvas: HTMLCanvasElement, dir: string, other: (m: FromWorker) => void): () => void {
  const w = new Worker(new URL('../worker/index.ts', import.meta.url), { type: 'module' })
  worker = w
  waiting = []
  w.onmessage = ({ data: m }: MessageEvent<FromWorker>) => {
    if (m.type === 'ready') {
      const offscreen = canvas.transferControlToOffscreen()
      w.postMessage({ type: 'start', canvas: offscreen, dir } satisfies ToWorker, [offscreen])
      const early = waiting ?? []
      waiting = null
      return early.forEach(post)
    }
    if (m.type === 'drawn') for (const l of drawn) l(m)
    if ('id' in m && m.id !== undefined) {
      const a = asked.get(m.id)
      asked.delete(m.id)
      if (m.type === 'problem') a?.reject(new Error(m.message))
      else a?.resolve(m as never)
    } else other(m)
  }
  w.onerror = (e) => other({ type: 'problem', message: `The preview stopped: ${e.message}` })
  return () => {
    w.terminate()
    if (worker === w) worker = null
    for (const a of asked.values()) a.reject(new Error('the preview was closed'))
    asked.clear()
  }
}
export const post = (m: ToWorker) => (waiting ? void waiting.push(m) : worker?.postMessage(m))
function request<T>(make: (id: number) => ToWorker): Promise<T> {
  return new Promise((resolve, reject) => {
    const id = next++
    asked.set(id, { resolve: resolve as never, reject })
    post(make(id))
  })
}
/** One frame as pixels, drawn apart from the preview. */
export const grab = (g: Grab) => request<Grabbed>((id) => ({ type: 'grab', id, ...g }))
/** The commands of SVG path data, or null when it cannot be read. */
export const cmdsOf = (path: string) => request<Extract<FromWorker, { type: 'cmds' }>>((id) => ({ type: 'path', id, path })).then((m) => m.cmds)

/** Keyframes that look like a move, or like what physics does when `move` is null, or why there can be none. */
export const convertOf = (project: Project, layer: string, move: string | null) => request<Extract<FromWorker, { type: 'converted' }>>((id) => ({ type: 'convert', id, project, layer, move })).then((m) => m.made)
/** Where a layer goes between two times of the project, as places on the frame. */
export const wayOf = (layer: string, from: number, to: number) => request<Extract<FromWorker, { type: 'way' }>>((id) => ({ type: 'way', id, layer, from, to })).then((m) => m.points)

/** Draws the pictures of a video in a worker of their own. Without the worker the port closes, and the export says so. */
export function renderFor(job: Render, port: MessagePort) {
  const w = new Worker(new URL('../worker/export.ts', import.meta.url), { type: 'module' })
  w.onmessage = () => w.postMessage(job, [port])
  w.onerror = () => (port.close(), w.terminate())
}

export type Sample = Extract<FromWorker, { type: 'sampled' }>
const samples = new Map<string, Promise<Sample>>()
/** The pictures of a move or an effect. `version` changes when the project's own effects do. */
export function sampleOf(kind: CatalogEntry['kind'], name: string, version: string): Promise<Sample> {
  const key = `${kind}/${name}/${version}`
  if (!samples.has(key)) samples.set(key, request<Sample>((id) => ({ type: 'sample', id, kind, name })).catch((e) => (samples.delete(key), Promise.reject(e))))
  return samples.get(key)!
}
