import { z } from 'zod'

const num = z.number()
const id = z.string().regex(/^[\w.-]{1,64}$/, 'ids use letters, numbers, dot, dash or underscore')
const color = z.string().regex(/^#([0-9a-f]{6}|[0-9a-f]{8})$/i, 'use #rrggbb or #rrggbbaa')

const Ease = z.union([
  z.enum(['linear', 'hold']),
  z.strictObject({ bezier: z.tuple([num.min(0).max(1), num, num.min(0).max(1), num]) }),
  z.strictObject({ spring: z.strictObject({ stiffness: num.positive().max(5000), damping: num.positive().max(500), mass: num.positive().max(100) }) }),
])
export type Ease = z.infer<typeof Ease>
export const EaseSchema = Ease

const SMOOTH: Ease = { bezier: [0.65, 0, 0.35, 1] }
export type Anim<T> = T | { keys: { t: number; v: T; ease: Ease }[] }
const anim = <S extends z.ZodType>(v: S) =>
  z.union([
    v,
    z.strictObject({
      keys: z
        .array(z.strictObject({ t: num, v, ease: Ease.default(SMOOTH) }))
        .min(1)
        .refine((k) => k.every((x, i) => i === 0 || x.t > k[i - 1]!.t), 'keys must be in time order'),
    }),
  ])
const n = anim(num)
const share = num.min(0).max(1)
const size = anim(num.min(0).max(20000))
const c = anim(color)
const point = anim(z.tuple([num, num]))
const path = anim(z.string().max(100_000))
const Fill = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('solid'), color: c }),
  z.strictObject({
    kind: z.enum(['linear', 'radial', 'sweep']),
    from: point.default([0, 0]),
    to: point.default([1, 1]),
    stops: z.array(z.strictObject({ at: anim(num.min(0).max(1)), color: c })).min(2),
  }),
])
export type Fill = z.infer<typeof Fill>
const Stroke = z.strictObject({
  width: size, color: c,
  /** Round when left out. */
  cap: z.enum(['round', 'butt', 'square']).optional(), join: z.enum(['round', 'miter', 'bevel']).optional(),
})
export type Stroke = z.infer<typeof Stroke>

const Transform = z.strictObject({
  x: n.default(0), y: n.default(0), z: n.default(0),
  anchorX: n.default(0.5), anchorY: n.default(0.5),
  scaleX: n.default(1), scaleY: n.default(1),
  rotation: n.default(0), rotateX: n.default(0), rotateY: n.default(0),
  opacity: n.default(1),
})
export type Transform = z.infer<typeof Transform>

const Mask = z.strictObject({
  id, path,
  x: n.default(0), y: n.default(0), scale: n.default(1), feather: size.default(0),
  mode: z.enum(['add', 'subtract', 'intersect']).default('add'),
})
export type Mask = z.infer<typeof Mask>

const MoveUse = z.strictObject({
  id, move: z.string(), at: num.default(0), duration: num.positive().default(1),
  params: z.record(z.string(), z.unknown()).default({}),
  /** Chance goes by this instead of by the layer's id, so that a layer that was cut in two goes on as it was. */
  seed: z.string().optional(),
})
export type MoveUse = z.infer<typeof MoveUse>

const EffectUse = z.strictObject({
  id, effect: z.string(), params: z.record(z.string(), z.union([n, c, z.string(), z.boolean()])).default({}),
  /** For effects that move by themselves: when their time starts, in seconds from the layer's start, and how long they take. Without them, the layer's own time. */
  at: num.optional(), duration: num.positive().optional(),
})
export type EffectUse = z.infer<typeof EffectUse>

export const BLENDS = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'colorDodge', 'colorBurn',
  'hardLight', 'softLight', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'add'] as const
export type BlendName = (typeof BLENDS)[number]

/** The settings that you changed by hand; see yours.ts. */
const yours = z.array(z.string()).default([])

/** One letter's own animation, on top of where the text puts it. Its keyframes count from the layer's start. */
const Letter = z.strictObject({
  id, x: n.default(0), y: n.default(0), scaleX: n.default(1), scaleY: n.default(1), rotation: n.default(0), skewX: n.default(0),
  opacity: n.default(1), blur: size.default(0), outline: n.default(0), outlineWidth: num.min(0).default(0),
  weight: anim(num.min(1).max(1000)).nullable().default(null), color: c.nullable().default(null), clip: z.boolean().default(false),
})
export type LetterKeys = z.infer<typeof Letter>

/** Takes part in the physics of the scene. A loose layer falls and is pushed; a fixed one goes its own way and pushes. */
const Body = z.strictObject({
  type: z.enum(['loose', 'fixed']).default('loose'), shape: z.enum(['box', 'circle', 'letters']).default('box'),
  bounce: num.min(0).max(1).default(0.3), friction: num.min(0).max(5).default(0.5), weight: num.positive().max(1000).default(1),
  /** At the start, in pixels and degrees a second. */
  pushX: num.default(0), pushY: num.default(0), spin: num.default(0),
  /** Pulls it back to where its own keyframes have it. 0 is none; a layer on a spring feels no gravity. */
  spring: num.min(0).max(5000).default(0), damping: num.min(0).max(500).default(12),
  /** Pulls loose layers towards it, in the units of gravity. Below 0 it pushes them away. */
  attract: num.default(0),
})
export type Body = z.infer<typeof Body>
const Physics = z.strictObject({
  at: num.min(0).default(0), duration: num.positive().max(20).default(5), gravityX: num.default(0), gravityY: num.default(2400),
  walls: z.enum(['none', 'floor', 'box']).default('floor'), /** Null is the bottom of the frame. */ floor: num.nullable().default(null), /** Null is the edge of the frame. */ left: num.nullable().default(null), right: num.nullable().default(null),
  /** `force` is the speed that it gives to what is right beside it. */
  bursts: z.array(z.strictObject({ id, at: num.min(0), x: num.default(0), y: num.default(0), force: num.default(1500), radius: num.positive().default(500) })).default([]),
})
export type Physics = z.infer<typeof Physics>

const base = {
  id, name: z.string(), parent: id.nullable().default(null),
  start: num.min(0).default(0), end: num.optional(),
  transform: Transform.prefault({}),
  masks: z.array(Mask).default([]),
  matte: z.strictObject({ layer: id, mode: z.enum(['alpha', 'luma']).default('alpha'), invert: z.boolean().default(false), show: z.boolean().default(false) }).nullable().default(null),
  blend: z.enum(BLENDS).default('normal'),
  effects: z.array(EffectUse).default([]), moves: z.array(MoveUse).default([]),
  body: Body.nullable().default(null), is3D: z.boolean().default(false), motionBlur: z.boolean().default(true), hidden: z.boolean().default(false),
  locked: z.boolean().default(false), yours,
  /** Only for layers across all scenes: under the scenes instead of over them. */
  behind: z.boolean().default(false),
}
const WHITE: Fill = { kind: 'solid', color: '#ffffff' }

const LayerInput = z.discriminatedUnion('type', [
  z.strictObject({
    ...base, type: z.literal('text'), text: z.string().max(20_000), font: z.string().default('System'),
    size: size.default(120), weight: anim(num.min(1).max(1000)).default(700), tracking: n.default(0),
    leading: num.positive().max(10).default(1.1), align: z.enum(['left', 'center', 'right']).default('center'),
    width: num.positive().nullable().default(null), fill: Fill.default(WHITE), stroke: Stroke.nullable().default(null),
    /** The line stands on this path instead of straight. The offset is a share of the path's length. */
    along: z.strictObject({ path, offset: n.default(0) }).nullable().default(null),
    /** One for each visible character, in reading order, or none at all. */
    letters: z.array(Letter).default([]),
  }),
  z.strictObject({
    ...base, type: z.literal('shape'), shape: z.enum(['rect', 'ellipse', 'path']).default('rect'), path: path.default(''), rule: z.enum(['nonzero', 'evenodd']).default('nonzero'),
    width: size.default(200), height: size.default(200), radius: size.default(0),
    fill: Fill.nullable().default(WHITE), stroke: Stroke.nullable().default(null), trimStart: n.default(0), trimEnd: n.default(1),
  }),
  z.strictObject({ ...base, type: z.literal('image'), asset: z.string(), width: size.default(400), height: size.default(300) }),
  /** A video file without its sound. It shows from `from` seconds of the file on, and its last picture when it is over. */
  z.strictObject({ ...base, type: z.literal('recording'), asset: z.string(), width: size.default(960), height: size.default(540), from: num.min(-3600).max(3600).default(0), speed: num.min(0.25).max(20).default(1), radius: size.default(0) }),
  z.strictObject({ ...base, type: z.literal('group') }),
  /** Its effects, masks and opacity work on everything under it. */
  z.strictObject({ ...base, type: z.literal('adjustment') }),
  /** Many small things that start anywhere in an area of this size and then go their own way. */
  z.strictObject({
    ...base, type: z.literal('particles'), width: size.default(400), height: size.default(100), mode: z.enum(['stream', 'burst']).default('stream'),
    /** So many a second, or all at once. A life is at most this long, and the spreads are shares of what they belong to. */
    amount: z.int().min(0).max(5000).default(60), life: num.min(0.05).max(60).default(2), lifeSpread: share.default(0.3),
    speed: num.default(200), speedSpread: share.default(0.4), angle: num.default(-90), spread: num.min(0).max(360).default(40),
    gravity: num.default(0), drag: num.min(0).max(100).default(0), /** How far it sways, and how many seconds one sway takes. */ drift: num.min(0).default(0), driftTime: num.min(0.1).max(60).default(3),
    size: num.min(0).max(4096).default(12), sizeEnd: num.min(0).max(4096).default(12), sizeSpread: share.default(0.3), /** Shares of its life. */ opacityIn: share.default(0.1), opacityOut: share.default(0.3),
    colors: z.array(color).min(1).max(8).default(['#ffffff']), shape: z.enum(['dot', 'ring', 'square', 'streak', 'confetti', 'image']).default('dot'), asset: z.string().nullable().default(null),
    spin: num.default(0), /** As if the stream had always run. */ warm: z.boolean().default(false),
    /** How far into its run it begins, and what chance goes by instead of the layer's id: a layer that was cut goes on as it was. */
    from: num.min(-3600).max(36000).default(0), seed: z.string().optional(),
  }),
])
type RawLayer = z.infer<typeof LayerInput>
type WithEnd<T> = T extends unknown ? Omit<T, 'end'> & { end: number } : never
export type Layer = WithEnd<RawLayer>
export type TextLayer = Extract<Layer, { type: 'text' }>
export type ShapeLayer = Extract<Layer, { type: 'shape' }>
export type ParticleLayer = Extract<Layer, { type: 'particles' }>
export type RecordingLayer = Extract<Layer, { type: 'recording' }>
export type ImageLayer = Extract<Layer, { type: 'image' }>

const Camera = z.strictObject({
  x: n.default(0), y: n.default(0), zoom: anim(num.positive()).default(1),
  rotation: n.default(0), tiltX: n.default(0), tiltY: n.default(0),
  /** The z that is sharp, and how fast 3D layers blur away from it. */
  focus: n.default(0), aperture: anim(num.min(0)).default(0), moves: z.array(MoveUse).default([]),
})
export type Camera = z.infer<typeof Camera>

/** How a scene gives way to the next one. It runs half before and half after the cut. */
const TransitionUse = z.strictObject({
  type: z.string(), duration: num.positive().max(60).default(0.6), ease: Ease.default(SMOOTH), params: z.record(z.string(), z.unknown()).default({}),
  /** Layers of this scene that become layers of the next one. */
  pairs: z.array(z.strictObject({ from: id, to: id })).default([]),
})
export type TransitionUse = z.infer<typeof TransitionUse>

const scene = {
  id, name: z.string().default(''),
  camera: Camera.prefault({}), physics: Physics.nullable().default(null), layers: z.array(LayerInput).default([]), locked: z.boolean().default(false), yours,
}
const Scene = z.strictObject({
  ...scene, duration: num.positive().max(3600), transition: TransitionUse.nullable().default(null),
  /** Null shows what lies behind: layers across all scenes that are marked so. */
  background: Fill.nullable().default({ kind: 'solid', color: '#000000' }),
})
/** The id of the layers across all scenes, which are kept like a scene of their own. */
export const OVERLAY = 'overlay'
// Its length, background and transition follow from the rest of the project.
const Overlay = z.strictObject({ ...scene, id: z.literal(OVERLAY).default(OVERLAY), duration: num.min(0).optional(), transition: z.null().default(null), background: z.null().default(null) })
export type Scene = Omit<z.infer<typeof Scene>, 'layers'> & { layers: Layer[] }

/** `at` is project time; `from` is where in the file it begins. Without a duration it plays to its end. */
const Sound = z.strictObject({
  id, name: z.string().default(''), asset: z.string(), at: num.min(0).default(0), from: num.min(0).default(0), duration: num.positive().nullable().default(null),
  volume: num.min(0).max(2).default(1), fadeIn: num.min(0).default(0), fadeOut: num.min(0).default(0), yours,
})
export type Sound = z.infer<typeof Sound>
const Marker = z.strictObject({ id, t: num.min(0), name: z.string().default(''), yours })
export type Marker = z.infer<typeof Marker>

const ProjectSchema = z.strictObject({
  version: z.literal(2), name: z.string().min(1),
  width: z.int().min(16).max(4096), height: z.int().min(16).max(4096),
  fps: z.union([z.literal(24), z.literal(30), z.literal(60)]),
  fonts: z.record(z.string(), z.string()).default({}),
  brand: z.strictObject({ colors: z.array(color).default([]), fonts: z.array(z.string()).default([]), logo: z.string().nullable().default(null) }).prefault({}),
  scenes: z.array(Scene).default([]), overlay: Overlay.prefault({}),
  audio: z.strictObject({ music: Sound.nullable().default(null), sounds: z.array(Sound).default([]) }).prefault({}), markers: z.array(Marker).default([]),
  seed: z.int().default(1),
})
export type Project = Omit<z.infer<typeof ProjectSchema>, 'scenes' | 'overlay'> & { scenes: Scene[]; overlay: Scene }
/** Every place where layers live. The scenes alone, `p.scenes`, are what plays one after the other. */
export const allScenes = (p: Project): Scene[] => [...p.scenes, p.overlay]
export const allLayers = (p: Project): Layer[] => allScenes(p).flatMap((s) => s.layers)

/** The layers that only lend their shape to another one and are not drawn themselves. */
export function lentLayers(layers: Layer[]): Set<string> {
  const used = layers.flatMap((l) => (l.matte ? [l.matte] : []))
  return new Set(used.filter((m) => !used.some((x) => x.layer === m.layer && x.show)).map((m) => m.layer))
}
/** When a scene begins, in project seconds. The layers across all scenes begin with the video. */
export const sceneStart = (p: Project, id: string): number => id === OVERLAY ? 0 : p.scenes.slice(0, p.scenes.findIndex((s) => s.id === id)).reduce((t, s) => t + s.duration, 0)

export class ProjectError extends Error {}

type Issue = z.core.$ZodIssue
/** Unions report one opaque "invalid input"; keep the branch that got furthest. */
function flatten(issue: Issue, prefix: PropertyKey[] = []): string[] {
  const path = [...prefix, ...issue.path]
  if (issue.code === 'invalid_union' && issue.errors.length) {
    const depth = (b: Issue[]) => Math.max(0, ...b.map((i) => i.path.length + (i.code === 'invalid_type' ? 0 : 0.5)))
    const best = issue.errors.reduce((a, b) => (depth(b) > depth(a) ? b : a))
    return best.flatMap((i) => flatten(i, path))
  }
  return [`${path.join('.') || 'project'}: ${issue.message}`]
}

export function parseProject(input: unknown): Project {
  const r = ProjectSchema.safeParse(input)
  if (!r.success) throw new ProjectError([...new Set(r.error.issues.flatMap((i) => flatten(i)))].join('\n'))
  const problems: string[] = []
  const seen = new Set<string>()
  const claim = (key: string, at: string) => {
    if (seen.has(key)) problems.push(`${at}.id: duplicate id "${key}"`)
    seen.add(key)
  }
  const check = (s: Omit<Scene, 'layers'> & { layers: RawLayer[] }, place: string): Scene => {
    claim(s.id, place)
    const layers = s.layers.map((l) => ({ ...l, end: l.end ?? s.duration })) as Layer[]
    const byId = new Map(layers.map((l) => [l.id, l]))
    layers.forEach((l, li) => {
      const at = `${place}.layers.${li}`
      claim(l.id, at)
      if (l.end <= l.start) problems.push(`${at}.end: must be after start (${l.start})`)
      if (l.parent !== null && !byId.has(l.parent)) problems.push(`${at}.parent: no layer "${l.parent}" in this scene`)
      if (l.matte && (l.matte.layer === l.id || !byId.has(l.matte.layer))) problems.push(`${at}.matte: no other layer "${l.matte.layer}" in this scene`)
      const chain = new Set<string>()
      for (let cur: Layer | undefined = l; cur; cur = cur.parent ? byId.get(cur.parent) : undefined) {
        if (chain.has(cur.id)) { problems.push(`${at}.parent: parent loop through "${cur.id}"`); break }
        chain.add(cur.id)
      }
    })
    // Drawing a layer needs its matte, and drawing a group needs its children; that must never come back round.
    const needs = (l: Layer) => [...(l.matte ? [l.matte.layer] : []), ...(l.type === 'group' ? layers.filter((x) => x.parent === l.id).map((x) => x.id) : [])]
    const done = new Set<string>()
    const circle = (id: string, open: string[]): boolean => {
      if (open.includes(id)) return true
      const l = byId.get(id)
      if (!l || done.has(id)) return false
      const found = needs(l).some((x) => circle(x, [...open, id]))
      done.add(id)
      return found
    }
    if (!problems.length) layers.forEach((l, li) => {
      if (l.matte && circle(l.id, [])) problems.push(`${place}.layers.${li}.matte: mattes and groups depend on each other in a circle`)
    })
    return { ...s, layers }
  }
  const { audio, markers } = r.data
  for (const [name, list] of [['audio', [...(audio.music ? [audio.music] : []), ...audio.sounds]], ['markers', markers]] as const)
    list.forEach((x, i) => list.findIndex((y) => y.id === x.id) < i && problems.push(`${name}: duplicate id "${x.id}"`))
  const { overlay } = r.data, whole = r.data.scenes.reduce((t, s) => t + s.duration, 0)
  const across = check({ ...overlay, duration: whole, layers: overlay.layers.map((l) => (l.end !== undefined && l.end === overlay.duration && l.start < whole ? { ...l, end: whole } : l)) }, OVERLAY)
  const scenes = r.data.scenes.map((s, i) => check(s, `scenes.${i}`))
  if (problems.length) throw new ProjectError(problems.join('\n'))
  return { ...r.data, scenes, overlay: across }
}

export function newProject(o: { name: string; width: number; height: number; fps: number }): Project {
  return parseProject({ version: 2, ...o })
}

export const projectDuration = (p: Project) => p.scenes.reduce((s, x) => s + x.duration, 0)
