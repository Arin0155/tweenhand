import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { applyCommands } from '../../src/document/commands.ts'
import { newProject, type Project } from '../../src/document/schema.ts'
import { loadEngine } from '../../src/engine/node.ts'
import { encodePng, type Engine } from '../../src/engine/skia.ts'

export const FONT = join(import.meta.dirname, '../fixtures/Arimo-VariableFont_wght.ttf')
const REFERENCE = join(import.meta.dirname, '../reference')

let engine: Promise<Engine> | undefined
export const testEngine = () => (engine ??= loadEngine())

/** One-scene project. x,y are measured from the frame centre. */
export function scene(layers: object[], o: { width?: number; height?: number; duration?: number; fps?: number; scene?: object } = {}): Project {
  const p = newProject({ name: 'T', width: o.width ?? 100, height: o.height ?? 100, fps: o.fps ?? 30 })
  return applyCommands({ ...p, fonts: { Arimo: FONT } }, [
    { op: 'addScene', scene: { id: 's', duration: o.duration ?? 2, layers: layers.map((l, i) => ({ name: `l${i}`, id: `l${i}`, ...l })), ...o.scene } },
  ])
}
export const box = (color: string, more: object = {}) => ({ type: 'shape', width: 20, height: 20, fill: { kind: 'solid', color }, ...more })

export function pixel(rgba: Uint8Array, width: number, x: number, y: number): [number, number, number] {
  const i = (y * width + x) * 4
  return [rgba[i]!, rgba[i + 1]!, rgba[i + 2]!]
}
export function meanDiff(a: Uint8Array, b: Uint8Array): number {
  expect(a.length).toBe(b.length)
  let s = 0
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i]! - b[i]!)
  return s / a.length
}
export function maxDiff(a: Uint8Array, b: Uint8Array): number {
  let m = 0
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i]! - b[i]!))
  return m
}
/** Compares with tests/reference/<name>.png. UPDATE_REFERENCE=1 rewrites it; look at the image before keeping it. */
export function matchReference(e: Engine, name: string, rgba: Uint8Array, w: number, h: number) {
  const file = join(REFERENCE, `${name}.png`)
  if (process.env.UPDATE_REFERENCE) {
    mkdirSync(REFERENCE, { recursive: true })
    writeFileSync(file, encodePng(e, rgba, w, h))
    return
  }
  if (!existsSync(file)) throw new Error(`no reference image ${name}.png; run UPDATE_REFERENCE=1 npm test and look at it`)
  const img = e.ck.MakeImageFromEncoded(readFileSync(file))!
  const want = img.readPixels(0, 0, { width: w, height: h, colorType: e.ck.ColorType.RGBA_8888, alphaType: e.ck.AlphaType.Unpremul, colorSpace: e.ck.ColorSpace.SRGB }) as Uint8Array
  img.delete()
  expect(meanDiff(rgba, want)).toBeLessThanOrEqual(1)
}

/** The scenes behind the reference images: 480x200. */
export const moveScene = (moves: object[], more: object = {}) =>
  scene([{ type: 'text', text: 'Ship it now\nor later', font: 'Arimo', size: 70, moves, ...more }], { width: 480, height: 200, duration: 4 })
export const effectScene = (effects: object[]) =>
  scene([
    { type: 'group', effects },
    { type: 'shape', parent: 'l0', width: 440, height: 150, radius: 30, fill: { kind: 'linear', to: [1, 0], stops: [{ at: 0, color: '#3322cc' }, { at: 1, color: '#cc3388' }] } },
    { type: 'text', parent: 'l0', text: 'Ship it', font: 'Arimo', size: 90 },
  ], { width: 480, height: 200, scene: { background: { kind: 'solid', color: '#6a7080' } } })
