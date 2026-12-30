import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import type { Effect } from '../catalog/types.ts'
import { compile, runEffect } from './effects.ts'
import { loadEngine } from './node.ts'
import { withScope } from './skia.ts'

export type EffectVerdict = { ok: true } | { ok: false; message: string }
const LIMIT = 5000, FRAME_LIMIT = 2500

/** Tries an effect at full HD in a separate process, so a runaway one can be stopped. */
export function testEffect(fx: Effect): Promise<EffectVerdict> {
  return new Promise((done) => {
    const child = execFile(process.execPath, [fileURLToPath(import.meta.url)], { timeout: LIMIT, killSignal: 'SIGKILL', maxBuffer: 1e6 }, (err, out) => {
      if (out) done(JSON.parse(out))
      else if (child.killed) done({ ok: false, message: 'too slow: it did not finish one full HD frame within 5 seconds. Use fewer loop steps' })
      else done({ ok: false, message: `the effect crashed: ${err?.message.split('\n')[0]}` })
    })
    child.stdin!.on('error', () => {})
    child.stdin!.end(JSON.stringify(fx))
  })
}

async function main() {
  let raw = ''
  for await (const chunk of process.stdin) raw += chunk
  const fx = JSON.parse(raw) as Effect & { sksl: string }, e = await loadEngine(), w = 1920, h = 1080
  const say = (v: EffectVerdict) => process.stdout.write(JSON.stringify(v))
  const made = compile(e, fx)
  if ('message' in made) return say({ ok: false, message: made.message })
  const values = Object.fromEntries(fx.params.map((p) => [p.name, p.default]))
  const spent = withScope((s) => {
    const image = s.use(e.withSurface(w, h, (surface, c) => {
      c.clear(e.ck.Color(200, 80, 40))
      return surface.makeImageSnapshot()
    }))
    const began = performance.now()
    e.withSurface(w, h, (surface, c) => {
      if (!runEffect({ e, s, c, clip: e.ck.LTRBRect(0, 0, w, h), image, w, h, k: 1, time: 0.5, seed: 1 }, fx, values, 0.5)) throw new Error('it could not run')
      surface.flush()
    })
    return performance.now() - began
  })
  say(spent > FRAME_LIMIT ? { ok: false, message: `too slow: one full HD frame takes ${(spent / 1000).toFixed(1)} s. Aim for under 0.5 s` } : { ok: true })
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
