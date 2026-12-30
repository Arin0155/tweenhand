import { copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { allEffects } from '../../src/catalog/effects/index.ts'
import { allMoves } from '../../src/catalog/index.ts'
import { readyParticles } from '../../src/catalog/particles.ts'
import { applyCommands } from '../../src/document/commands.ts'
import { renderFrame } from '../../src/engine/render.ts'
import { grab, startApp } from '../helpers/app.ts'
import type { Project } from '../../src/document/schema.ts'
import { box, effectScene, FONT, meanDiff, moveScene, scene, testEngine } from '../helpers/image.ts'

const e = await testEngine()

test('letters of every kind look the same on the chip', async () => {
  const a = await startApp('playful')
  try {
    const text = (id: string, y: number, more: object) => ({ type: 'text', id, name: id, text: 'Relay 48', font: 'Rubik', weight: 700, size: 90, fill: { kind: 'solid', color: '#ffffff' }, transform: { x: 0.3, y }, ...more })
    const p = applyCommands(await a.saved(), [{ op: 'addScene', index: 0, scene: { id: 'letters', name: 'Letters', duration: 1, layers: [
      text('plain', -400, {}),
      text('gradient', -260, { fill: { kind: 'linear', stops: [{ at: 0, color: '#ff0000' }, { at: 1, color: '#00aaff' }] } }),
      text('stroke', -120, { stroke: { color: '#ff0000', width: 6 } }),
      text('small', -30, { size: 18 }),
      text('shrunk', 20, { transform: { x: 0.3, y: 20, scaleX: 0.05, scaleY: 0.05 } }),
      text('tilted', 200, { transform: { x: 0.3, y: 200, rotation: 12, scaleX: 1.6, scaleY: 1.6 } }),
      text('blurred', 420, { moves: [{ id: 'b', move: 'blurIn', at: 0, duration: 1 }] }),
    ] } }] as never)
    const got = (await grab(a, 0.4, 0.5, 1, p)).rgba, want = renderFrame(e, a.dir, p, 0.4, { scale: 0.5 })
    const half = 960 * 4
    for (const [name, from, to] of [['plain', 40, 105], ['gradient', 108, 175], ['stroke', 178, 245], ['small', 246, 262], ['shrunk', 270, 290], ['tilted', 295, 445], ['blurred', 450, 520]] as const)
      expect(meanDiff(got.slice(from * half, to * half), want.slice(from * half, to * half)), name).toBeLessThan(1)
  } finally {
    await a.close()
  }
})

test('every move, effect, mask and way of blending looks the same on the chip', async () => {
  const a = await startApp('playful'), wide = { width: 480, height: 200, scene: { background: { kind: 'solid', color: '#6a7080' } } }
  const mask = (mode: string) => ({ masks: [{ id: 'k', mode, path: 'M20 20 H200 V120 H20 Z', feather: 24 }] })
  const cases: [string, Project, number][] = [
    ...allMoves.flatMap((m) => [0.25, 0.6].map((t): [string, Project, number] => [`${m.id} at ${t}`, moveScene([{ id: 'm', move: m.id, duration: 1, params: {} }]), t])),
    ...allEffects.map((x): [string, Project, number] => [x.id, effectScene([{ id: 'x', effect: x.id }]), 0.5]),
    ...['add', 'subtract', 'intersect'].map((mode): [string, Project, number] => [`${mode} mask`, scene([box('#ff8800', { width: 240, height: 140, ...mask(mode) })], wide), 0]),
    ...readyParticles.map((x): [string, Project, number] => [x.id, scene([{ type: 'particles', ...x.layer(480, 200) }], wide), 1.2]),
    ...['multiply', 'screen', 'overlay'].map((blend): [string, Project, number] => [blend, scene([box('#ff8800', { width: 240, height: 140, blend })], wide), 0]),
  ]
  try {
    // The window may read only the project's own files and installed fonts.
    copyFileSync(FONT, join(a.dir, 'Arimo.ttf'))
    const off: string[] = []
    for (const [name, plain, t] of cases) {
      const project = { ...plain, fonts: { Arimo: 'Arimo.ttf' } }
      const got = await grab(a, t, 1, 1, project).then((g) => g.rgba, (x: Error) => x.message)
      const d = typeof got === 'string' ? got : meanDiff(got, renderFrame(e, a.dir, project, t))
      // Skia draws thin lines on letters slightly wider on the chip, and blurs with other rounding. Neither can be seen.
      if (typeof d === 'string' || d > (name.startsWith('outlineToFill') ? 2.5 : 1.25)) off.push(`${name}: ${typeof d === 'string' ? d : d.toFixed(2)}`)
    }
    expect(off).toEqual([])
  } finally {
    await a.close()
  }
})
