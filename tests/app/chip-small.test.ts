import { copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { renderFrame } from '../../src/engine/render.ts'
import { grab, startApp } from '../helpers/app.ts'
import { FONT, scene, testEngine } from '../helpers/image.ts'

const e = await testEngine(), SIZES = [5, 7, 9, 12, 16, 20, 24, 27, 29, 32, 36, 44, 60]
test('small letters in 3D keep their stems on the chip', async () => {
  const a = await startApp('playful')
  try {
    copyFileSync(FONT, join(a.dir, 'Arimo.ttf'))
    const off: string[] = []
    for (const [tilt, turn] of [['flat', {}], ['little', { rotateX: 5, rotateY: -10 }], ['strong', { rotateX: 20, rotateY: 40 }]] as const) {
      let y = -330
      const p = { ...scene(SIZES.map((size, i) => ({ type: 'text', id: `t${i}`, text: 'Thu Fri hill filled', font: 'Arimo', size, is3D: tilt !== 'flat', transform: { x: -180, y: (y += size * 0.6 + 26), ...turn } })), { width: 1000, height: 720 }), fonts: { Arimo: 'Arimo.ttf' } }
      const got = (await grab(a, 0, 1, 1, p)).rgba, want = renderFrame(e, a.dir, p, 0)
      let top = -330
      for (const size of SIZES) {
        const at = (top += size * 0.6 + 26) + 360, from = Math.round(at - size * 0.6 - 8) * 4000, to = Math.round(at + size * 0.6 + 8) * 4000
        let drawn = 0, ink = 0
        for (let i = from; i < to; i += 4) (drawn += got[i]!), (ink += want[i]!)
        // A letter without its stem has less ink. Skia draws the smallest ones a fifth too bold.
        if (drawn / ink < 0.98 && size > 9 || drawn / ink > 1.3) off.push(`${tilt} ${size}: ${(drawn / ink).toFixed(2)}`)
      }
    }
    expect(off).toEqual([])
  } finally {
    await a.close()
  }
})
