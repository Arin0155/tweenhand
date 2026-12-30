import { renderFrame } from '../../src/engine/render.ts'
import { type Clip, grab, startApp } from '../helpers/app.ts'
import { meanDiff, testEngine } from '../helpers/image.ts'

const e = await testEngine()
const far = (a: Uint8Array, b: Uint8Array) => a.reduce((n, v, i) => n + (Math.abs(v - b[i]!) > 8 ? 1 : 0), 0) / a.length

test.each<[Clip, number[]]>([['clean', [2.4, 7.4]], ['bold', [0.5, 5, 5.55]], ['playful', [2.4, 5.6]]])('the chip draws what the processor draws: %s', async (clip, times) => {
  const a = await startApp(clip)
  try {
    const p = await a.saved()
    for (const t of times)
      for (const blurSamples of [1, 16]) {
        const got = await grab(a, t, 0.5, blurSamples), want = renderFrame(e, a.dir, p, t, { scale: 0.5, blurSamples })
        expect([got.width, got.height]).toEqual([960, 540])
        expect(meanDiff(got.rgba, want), `${t} s, ${blurSamples} samples`).toBeLessThan(1)
        expect(far(got.rgba, want), `${t} s, ${blurSamples} samples`).toBeLessThan(0.015)
      }
  } finally {
    await a.close()
  }
}, 90_000) // the processor needs seconds for each of these pictures
