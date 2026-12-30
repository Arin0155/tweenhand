import type { RuntimeEffect } from 'canvaskit-wasm'
import { z } from 'zod'
import { allEffects } from '../catalog/effects/index.ts'
import type { Effect, EffectDraw } from '../catalog/types.ts'
import { parseColor } from './animate.ts'
import type { Engine } from './skia.ts'

const EffectFile = z.strictObject({
  name: z.string().min(1).max(80), description: z.string().max(500).default(''), tags: z.array(z.string()).default([]),
  params: z.array(z.strictObject({
    name: z.string().regex(/^[a-z][A-Za-z0-9]{0,30}$/, 'setting names start with a small letter and use letters and digits'),
    label: z.string().max(80), type: z.enum(['number', 'color']), default: z.union([z.number(), z.string()]), min: z.number().optional(), max: z.number().optional(),
  })).max(24).default([]),
  reach: z.number().min(0).max(4000).optional(),
})
export type EffectFile = z.infer<typeof EffectFile>
export const parseEffectFile = (raw: unknown) => EffectFile.parse(raw)
export const EFFECT_ID = /^[a-z][A-Za-z0-9]{0,40}$/

type Compiled = { program: RuntimeEffect; usesImage: boolean } | { message: string }
const programs = new WeakMap<Engine, Map<string, Compiled>>()
const BUILT_IN = ['size', 'time', 'progress']

export function compile(e: Engine, fx: Effect & { sksl: string }): Compiled {
  let known = programs.get(e)
  if (!known) programs.set(e, (known = new Map()))
  const key = fx.params.map((p) => p.name).join() + fx.sksl
  let made = known.get(key)
  if (!made) known.set(key, (made = build(e, fx)))
  return made
}
function build(e: Engine, fx: Effect & { sksl: string }): Compiled {
  let message = 'the effect could not be compiled'
  const program = e.ck.RuntimeEffect.Make(fx.sksl, (m) => (message = m))
  if (!program) return { message }
  const fail = (m: string): Compiled => (program.delete(), { message: m })
  const code = fx.sksl.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '')
  const shaders = [...code.matchAll(/uniform\s+(?:shader|colorFilter|blender)\s+(\w+)/g)].map((m) => m[1]!)
  const other = shaders.find((n) => n !== 'image')
  if (other) return fail(`"${other}" is not available; the only picture an effect receives is "uniform shader image"`)
  for (let i = 0; i < program.getUniformCount(); i++) {
    const name = program.getUniformName(i), u = program.getUniform(i), floats = u.columns * u.rows
    const type = fx.params.find((p) => p.name === name)?.type
    if (!type && !BUILT_IN.includes(name)) return fail(`uniform "${name}" is not a declared setting. Available: ${[...BUILT_IN, ...fx.params.map((p) => p.name)].join(', ')}`)
    const want = name === 'size' ? 2 : type === 'color' ? 4 : 1
    if (floats !== want || u.isInteger) return fail(`uniform "${name}" must be a float${want > 1 ? want : ''}`)
  }
  return { program, usesImage: shaders.length > 0 }
}

/** Runs an effect on a picture, drawing the result on x.c. Returns false when the effect cannot run. */
export function runEffect(x: EffectDraw, fx: Effect, values: Record<string, unknown>, progress: number): boolean {
  if ('draw' in fx) {
    fx.draw(x, values)
    return true
  }
  const made = compile(x.e, fx), { ck } = x.e
  if ('message' in made) return false
  const { program } = made, floats = new Float32Array(program.getUniformFloatCount())
  for (let i = 0; i < program.getUniformCount(); i++) {
    const name = program.getUniformName(i)
    const v = name === 'size' ? [x.w / x.k, x.h / x.k] : name === 'time' ? [x.time] : name === 'progress' ? [progress] : typeof values[name] === 'string' ? parseColor(values[name]) : [Number(values[name])]
    floats.set(v, program.getUniform(i).slot)
  }
  const clamp = ck.TileMode.Clamp
  const image = made.usesImage ? [x.s.use(x.image.makeShaderOptions(clamp, clamp, ck.FilterMode.Linear, ck.MipmapMode.None, [1 / x.k, 0, 0, 0, 1 / x.k, 0, 0, 0, 1]))] : []
  if (fx.fills) return drawField(x, program, floats, made.usesImage)
  const shader = program.makeShaderWithChildren(floats, image)
  if (!shader) return false
  const paint = x.s.use(new ck.Paint())
  paint.setShader(x.s.use(shader))
  paint.setDither(true)
  x.c.save()
  x.c.scale(x.k, x.k)
  x.c.drawPaint(paint)
  x.c.restore()
  return true
}

const FIELD_SHRINK = 4
/** Draws a smooth colour field small, enlarges it, and cuts it to the picture's shape. */
function drawField(x: EffectDraw, program: RuntimeEffect, floats: Float32Array, usesImage: boolean): boolean {
  const { ck } = x.e, w = Math.ceil(x.w / FIELD_SHRINK) + 1, h = Math.ceil(x.h / FIELD_SHRINK) + 1, step = FIELD_SHRINK / x.k
  const shader = program.makeShaderWithChildren(floats, usesImage ? [x.s.use(ck.Shader.MakeColor(ck.WHITE, ck.ColorSpace.SRGB))] : [], [step, 0, 0, 0, step, 0, 0, 0, 1].map((v) => (v ? (v === 1 ? 1 : 1 / v) : 0)))
  if (!shader) return false
  const paint = x.s.use(new ck.Paint())
  paint.setShader(x.s.use(shader))
  const small = x.s.use(x.e.withSurface(w, h, (surface, c) => (c.drawPaint(paint), surface.makeImageSnapshot())))
  const grow = x.s.use(new ck.Paint()), cut = x.s.use(new ck.Paint())
  grow.setShader(x.s.use(small.makeShaderOptions(ck.TileMode.Clamp, ck.TileMode.Clamp, ck.FilterMode.Linear, ck.MipmapMode.None, [FIELD_SHRINK, 0, 0, 0, FIELD_SHRINK, 0, 0, 0, 1])))
  grow.setDither(true)
  x.c.drawPaint(grow)
  cut.setBlendMode(ck.BlendMode.DstIn)
  x.c.drawImage(x.image, 0, 0, cut)
  return true
}

type Loaded = { effects: Effect[]; errors: { id: string; message: string }[] }
const folders = new WeakMap<Engine, Map<string, { stamp: string; loaded: Loaded }>>()

/** Effects stored in a project's effects folder. Files are read again only after they change. */
export function loadProjectEffects(e: Engine, dir: string): Loaded {
  const folder = `${dir}/effects`, names = e.files.list(folder).filter((f) => f.endsWith('.json')).sort()
  if (!names.length) return { effects: [], errors: [] }
  const read = (n: string) => new TextDecoder().decode(e.files.read(`${folder}/${n}`) ?? fail(`${n} is missing`))
  const stamp = names.flatMap((n) => [n, n.replace(/json$/, 'sksl')]).map((n) => `${n}:${e.files.stamp(`${folder}/${n}`)}`).join()
  let known = folders.get(e)
  if (!known) folders.set(e, (known = new Map()))
  const old = known.get(dir)
  if (old?.stamp === stamp) return old.loaded
  const loaded: Loaded = { effects: [], errors: [] }
  for (const n of names) {
    const id = n.slice(0, -5)
    try {
      const { reach, ...file } = parseEffectFile(JSON.parse(read(n)))
      const fx = { id, ...file, ...(reach === undefined ? {} : { reach: () => reach }), sksl: read(`${id}.sksl`) }
      const made = compile(e, fx)
      if ('message' in made) throw new Error(made.message)
      loaded.effects.push(fx)
    } catch (err) {
      loaded.errors.push({ id, message: (err as Error).message })
    }
  }
  known.set(dir, { stamp, loaded })
  return loaded
}
function fail(message: string): never {
  throw new Error(message)
}
/** A project's own effect wins over a built-in one with the same id. */
export const effectsFor = (e: Engine, dir: string): Effect[] => {
  const own = loadProjectEffects(e, dir).effects
  return [...own, ...allEffects.filter((x) => !own.some((o) => o.id === x.id))]
}
