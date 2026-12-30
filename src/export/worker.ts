import type { Project } from '../document/schema.ts'
import { loadEngine } from '../engine/node.ts'
import { renderFrame } from '../engine/render.ts'

export type Job = { dir: string; project: Project; blurSamples: number; /** Frame n is the picture at the time at + n / fps. */ at: number; fps: number; clear: boolean }
export type Reply = { frame: number; rgba: Uint8Array } | { frame: number; error: string }

const engine = await loadEngine()
let job: Job | null = null
process.on('message', (m: Job | number) => {
  if (typeof m !== 'number') {
    job = m
    return
  }
  let reply: Reply
  const { dir, project, blurSamples, at, fps, clear } = job!
  try {
    reply = { frame: m, rgba: renderFrame(engine, dir, project, at + m / fps, { blurSamples, clear }) }
  } catch (e) {
    reply = { frame: m, error: (e as Error).message }
  }
  process.send!(reply, (err: Error | null) => err && process.exit())
})
// If the app goes away, so does this process.
process.on('disconnect', () => process.exit())
