import type { Project } from '../../src/document/schema.ts'
import { renderFrame } from '../../src/engine/render.ts'
import { scene, testEngine } from '../helpers/image.ts'

const e = await testEngine()

test('5,000 specks draw in under 30 ms on the processor at 1080p', () => {
  const p = (shape: string, amount: number) => scene([{ type: 'particles', shape, amount, mode: 'burst', width: 1900, height: 1000, size: 8, life: 10 }], { width: 1920, height: 1080 })
  for (const shape of ['dot', 'confetti']) {
    // The fastest run, without what an empty frame costs.
    const fast = (q: Project) => Math.min(...Array.from({ length: 12 }, (_, i) => { const began = performance.now(); renderFrame(e, '', q, 0.5 + i / 30); return performance.now() - began }))
    expect(fast(p(shape, 5000)) - fast(p(shape, 1))).toBeLessThan(30)
  }
})
