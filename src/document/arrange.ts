import { allEffects } from '../catalog/effects/index.ts'
import { isKeyed, valueAt } from '../engine/animate.ts'
import { identity, inverse, type Mat, multiply, project, translate } from '../engine/matrix.ts'
import { localMatrix } from '../engine/render.ts'
import { applyCommands, type Command } from './commands.ts'
import { allScenes, type Anim, type Layer, type MoveUse, type Project, type Scene, type Transform } from './schema.ts'
import { difference } from './settings.ts'

// Times here are seconds of the scene.
const near = 1e-6
/** Without the crumbs of adding fractions, such as 0.30000000000000004. */
const tidy = (v: number) => Math.round(v * 1e9) / 1e9
const clamp = (v: number, least: number, most: number) => Math.max(least, Math.min(most, v))

/** An id that is not taken yet; it is added to the taken ones. */
export function freshId(taken: Set<string>, like: string): string {
  const stem = like.replace(/-\d+$/, '').slice(0, 58)
  let id = like
  for (let n = 2; taken.has(id); n++) id = `${stem}-${n}`
  taken.add(id)
  return id
}
export const idsOf = (p: Project) => new Set(allScenes(p).flatMap((s) => [s.id, ...s.layers.map((l) => l.id)]))
export const sceneOf = (p: Project, layer: string | undefined): Scene | undefined => allScenes(p).find((s) => s.layers.some((l) => l.id === layer))
/** These layers and everything that hangs on them, in the scene's order. */
export function withContents(scene: Scene, ids: string[]): Layer[] {
  const all = new Set(ids)
  for (let before = 0; before !== all.size; ) {
    before = all.size
    for (const l of scene.layers) if (l.parent && all.has(l.parent)) all.add(l.id)
  }
  return scene.layers.filter((l) => all.has(l.id))
}
/** Leaves out layers that go along anyway because something they hang on is there too. */
export function tops(scene: Scene, ids: string[]): string[] {
  const parent = new Map(scene.layers.map((l) => [l.id, l.parent])), all = new Set(ids)
  return ids.filter((id) => {
    let up = parent.get(id)
    while (up && !all.has(up)) up = parent.get(up)
    return parent.has(id) && !up
  })
}

// ---------- time
/** Moves layers in time, with what hangs on them. They stop at the ends of the scene; one that already runs to the end starts later instead. */
export function slide(p: Project, ids: string[], dt: number, keepEnds = false): Command[] {
  const scene = sceneOf(p, ids[0]), frame = 1 / p.fps
  if (!scene) return []
  const all = withContents(scene, ids), own = all.filter((l) => ids.includes(l.id)), full = (l: Layer) => l.end >= scene.duration - near
  const most = Math.min(...own.map((l) => scene.duration - (full(l) ? l.start + frame : l.end))), by = clamp(dt, -Math.min(...own.map((l) => l.start)), Math.max(0, most))
  return Math.abs(by) < near ? [] : all.map((l) => {
    if (own.includes(l)) return { op: 'setLayer', layer: l.id, set: { start: tidy(l.start + by), end: full(l) && (by > 0 || keepEnds) ? l.end : tidy(l.end + by) } }
    // What hangs on them may be cut off by the scene, but its animation still goes along.
    const start = tidy(clamp(l.start + by, 0, scene.duration - frame)), end = full(l) ? l.end : tidy(clamp(l.end + by, start + frame, scene.duration))
    return { op: 'setLayer', layer: l.id, set: { ...(Math.abs(l.start + by - start) > near && retimed(l, l.start + by - start)), start, end } }
  })
}
/** Starts the layers one after the other, in the order given. Those that run to the end of the scene still do. */
export function stagger(p: Project, ids: string[], step: number): Command[] {
  const scene = sceneOf(p, ids[0]), start = (id: string) => scene!.layers.find((l) => l.id === id)!.start
  return scene ? ids.flatMap((id, i) => slide(p, [id], start(ids[0]!) + i * step - start(id), true)) : []
}

const later = (v: unknown, dt: number): unknown =>
  Array.isArray(v) ? v.map((x) => later(x, dt))
  : typeof v !== 'object' || v === null ? v
  : 'keys' in v && Array.isArray(v.keys) ? { keys: v.keys.map((k) => ({ ...k, t: tidy(k.t + dt) })) }
  : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, later(x, dt)]))
const built = new Map(allEffects.map((x) => [x.id, x]))
/** Does an effect move by itself? Of a project's own effects that is not known here, so they count as moving. */
const runs = (effect: string) => {
  const fx = built.get(effect)
  return !fx || ('sksl' in fx && /\b(time|progress)\b/.test(fx.sksl))
}
/** A layer with everything inside it moved by dt, so that it keeps its place when the layer gets another start or end. */
const shifted = (l: Layer, dt: number) => ({
  ...(later(l, dt) as Layer), moves: l.moves.map((m) => ({ ...m, at: tidy(m.at + dt) })),
  effects: (later(l.effects, dt) as Layer['effects']).map((x) => (runs(x.effect) ? { ...x, at: tidy((x.at ?? 0) + dt), duration: x.duration ?? tidy(l.end - l.start) } : x)),
  ...(l.type === 'particles' && { from: tidy(l.from - dt) }), ...(l.type === 'recording' && { from: tidy(l.from - dt * l.speed) }),
})
const retimed = (l: Layer, dt: number) => difference(l, shifted(l, dt))
/** The shortest length of a scene: what runs to its end has to be seen for one frame. */
export const shortestScene = (s: Scene, fps: number): number =>
  Math.max(1, ...s.layers.filter((l) => l.end === s.duration).map((l) => Math.floor(l.start * fps + near) + 1)) / fps
/** Gives a layer another start or end. Keyframes and moves keep their place in time. */
export function trim(p: Project, id: string, side: 'start' | 'end', t: number): Command[] {
  const scene = sceneOf(p, id), l = scene?.layers.find((x) => x.id === id), frame = 1 / p.fps
  if (!scene || !l) return []
  const at = tidy(side === 'start' ? clamp(t, 0, l.end - frame) : clamp(t, l.start + frame, Math.max(scene.duration, l.start + frame)))
  return Math.abs(at - l[side]) < near ? [] : [{ op: 'setLayer', layer: id, set: { ...retimed(l, side === 'start' ? l.start - at : 0), [side]: at } }]
}

// ---------- links
/** Every place where a layer or a scene names a layer, except the layers of a scene themselves. Moves call such a setting `to` or `layer`. */
export function layerRefs(x: Layer | Scene): { path: string; id: string }[] {
  const named = (moves: MoveUse[], at: string) => moves.flatMap((m) => ['to', 'layer'].flatMap((k) => (typeof m.params[k] === 'string' && m.params[k] ? [{ path: `${at}.${m.id}.params.${k}`, id: m.params[k] as string }] : [])))
  if ('layers' in x) return [...named(x.camera.moves, 'camera.moves'), ...(x.transition?.pairs ?? []).flatMap((p, i) => [{ path: `transition.pairs.${i}.from`, id: p.from }, { path: `transition.pairs.${i}.to`, id: p.to }])]
  return [...(x.parent ? [{ path: 'parent', id: x.parent }] : []), ...(x.matte ? [{ path: 'matte.layer', id: x.matte.layer }] : []), ...named(x.moves, 'moves')]
}
/** The same moves, going by other layers. Those without one keep their place, but go by none. */
const linked = (moves: MoveUse[], link: (id: string, m: MoveUse) => string | null): MoveUse[] => moves.map((m) => {
  const params = { ...m.params }
  for (const k of ['to', 'layer']) if (typeof params[k] === 'string' && params[k]) params[k] = link(params[k], m) ?? ''
  return { ...m, params }
})

// ---------- copies
/** Commands that add layers with new ids. Links between them are kept; `place` gives the index for the nth one. */
function add(p: Project, scene: string, layers: Layer[], place: (n: number) => number): { commands: Command[]; ids: Map<string, string> } {
  const taken = idsOf(p), ids = new Map(layers.map((l) => [l.id, freshId(taken, l.id)])), there = new Set(allScenes(p).find((s) => s.id === scene)?.layers.map((l) => l.id))
  const link = (id: string | null) => (id === null ? null : (ids.get(id) ?? (there.has(id) ? id : null)))
  const commands: Command[] = [], added = new Set<number>()
  // Every command has to leave a sound project behind, so parents come first and mattes last.
  const one = (n: number) => {
    if (added.has(n)) return
    const l = layers[n]!, above = layers.findIndex((x) => x.id === l.parent)
    if (above >= 0) one(above)
    commands.push({ op: 'addLayer', scene, index: place(n) + [...added].filter((x) => x < n).length, layer: { ...l, id: ids.get(l.id), parent: link(l.parent), moves: linked(l.moves, link), matte: null, locked: false, yours: [] } })
    added.add(n)
  }
  layers.forEach((_, n) => one(n))
  for (const l of layers) {
    const matte = l.matte && link(l.matte.layer)
    if (matte) commands.push({ op: 'setLayer', layer: ids.get(l.id)!, set: { matte: { ...l.matte, layer: matte } } })
  }
  return { commands, ids }
}
type Made = { commands: Command[]; ids: string[] }
const NONE: Made = { commands: [], ids: [] }
/** Copies layers of one scene, with their contents, right above the originals. `ids` are the new ones, in the order given. */
export function copy(p: Project, ids: string[]): Made {
  const scene = sceneOf(p, ids[0])
  if (!scene) return NONE
  const layers = withContents(scene, ids), top = scene.layers.lastIndexOf(layers.at(-1)!) + 1, made = add(p, scene.id, layers, () => top)
  return { commands: made.commands, ids: ids.flatMap((id) => made.ids.get(id) ?? []) }
}
/** Layers that were copied, to be pasted into any scene. */
export type Taken = { layers: Layer[]; ids: string[]; duration: number }
export function take(p: Project, ids: string[]): Taken | null {
  const scene = sceneOf(p, ids[0])
  return scene ? { layers: withContents(scene, ids), ids: tops(scene, ids), duration: scene.duration } : null
}
/** Puts them in front of everything, at the times they had, as far as the scene is long enough. */
export function paste(p: Project, scene: string, { layers, ids, duration }: Taken): Made {
  const to = allScenes(p).find((s) => s.id === scene)
  if (!to) return NONE
  const fitted = layers.map((l) => {
    const start = Math.min(l.start, to.duration - 1 / p.fps)
    return { ...l, start, end: l.end >= duration - near ? to.duration : clamp(l.end, start + 1 / p.fps, to.duration) }
  })
  const made = add(p, scene, fitted, () => to.layers.length)
  return { commands: made.commands, ids: ids.map((id) => made.ids.get(id)!) }
}
/** Copies a whole scene, right after itself. */
export function copyScene(p: Project, id: string): { commands: Command[]; id: string } {
  const index = p.scenes.findIndex((s) => s.id === id), s = p.scenes[index]!, next = freshId(idsOf(p), id)
  const first: Command = { op: 'addScene', index: index + 1, scene: { ...s, id: next, name: `${s.name || s.id} copy`, layers: [], locked: false, yours: [] } }
  const { commands, ids } = add(applyCommands(p, [first]), next, s.layers, () => 0), link = (id: string) => ids.get(id) ?? null, { transition: t } = s
  // The copy goes between the scene and the one after it, so it is the copy that hands its layers over.
  return { commands: [first, ...commands,
    ...(s.camera.moves.length ? [{ op: 'setScene', scene: next, set: { camera: { moves: linked(s.camera.moves, link) } } } as Command] : []),
    ...(t?.pairs.length ? [{ op: 'setScene', scene: next, set: { transition: { ...t, pairs: t.pairs.map((x) => ({ ...x, from: ids.get(x.from) ?? x.from })) } } }, { op: 'setScene', scene: id, set: { transition: { ...t, pairs: [] } } }] as Command[] : []),
  ], id: next }
}
/** Cuts layers in two at a time. What hangs on them or takes its shape from them is cut along. `ids` are the new second parts. */
export function split(p: Project, ids: string[], t: number): Made {
  const scene = sceneOf(p, ids[0])
  if (!scene) return NONE
  let all = withContents(scene, ids)
  for (let before = 0; before !== all.length; ) {
    before = all.length
    all = withContents(scene, [...all.map((l) => l.id), ...scene.layers.filter((l) => l.matte && all.some((x) => x.id === l.matte!.layer)).map((l) => l.id)])
  }
  const cut = all.filter((l) => l.start < t - near && l.end > t + near), at = tidy(t)
  const second = cut.map((l) => {
    const next = shifted(l, l.start - at)
    return { ...next, start: at, moves: next.moves.map((m) => ({ ...m, seed: m.seed ?? l.id })), ...(l.type === 'particles' && { seed: l.seed ?? l.id }) } as Layer
  })
  const made = add(p, scene.id, second, (n) => scene.layers.indexOf(cut[n]!) + 1)
  // What only begins after the cut belongs to the second part.
  const after = all.filter((l) => l.start >= t - near).flatMap((l): Command[] => {
    const parent = made.ids.get(l.parent ?? ''), matte = made.ids.get(l.matte?.layer ?? '')
    return parent || matte ? [{ op: 'setLayer', layer: l.id, set: { ...(parent && { parent }), ...(matte && { matte: { ...l.matte, layer: matte } }) } }] : []
  })
  // A cursor clicks the part that is there at its click, which comes late in its move.
  const other = (start: number) => (id: string, m: MoveUse) => (start + m.at + m.duration * 0.8 >= t - near ? made.ids.get(id) : null) ?? id
  const turned = scene.layers.filter((l) => !cut.includes(l)).flatMap((l): Command[] => {
    const moves = linked(l.moves, other(l.start))
    return JSON.stringify(moves) === JSON.stringify(l.moves) ? [] : [{ op: 'setLayer', layer: l.id, set: { moves } }]
  })
  const camera = linked(scene.camera.moves, other(0)), looks = JSON.stringify(camera) === JSON.stringify(scene.camera.moves) ? [] : [{ op: 'setScene', scene: scene.id, set: { camera: { moves: camera } } } as Command]
  // A match move takes a layer as it is at the end of its scene, which is now the second part.
  const pairs = scene.transition?.pairs.map((x) => ({ ...x, from: made.ids.get(x.from) ?? x.from })), hands: Command[] = pairs?.some((x, i) => x.from !== scene.transition!.pairs[i]!.from) ? [{ op: 'setScene', scene: scene.id, set: { transition: { pairs } } }] : []
  return { commands: [...made.commands, ...after, ...turned, ...looks, ...hands, ...cut.map((l): Command => ({ op: 'setLayer', layer: l.id, set: { ...retimed(l, 0), end: at } }))], ids: ids.flatMap((id) => made.ids.get(id) ?? []) }
}

// ---------- groups
/** Runs steps that each build on the one before, and gives all their commands. */
function inTurn(p: Project, steps: ((p: Project) => Command[])[]): Command[] {
  return steps.reduce<{ p: Project; all: Command[] }>(({ p, all }, step) => {
    const more = step(p)
    return { p: applyCommands(p, more), all: [...all, ...more] }
  }, { p, all: [] }).all
}
const layerIn = (scene: Scene, id: string | null) => scene.layers.find((l) => l.id === id)
/** The nearest group around a layer. */
export function groupAround(scene: Scene, l: Layer): string | null {
  let up = layerIn(scene, l.parent)
  while (up && up.type !== 'group') up = layerIn(scene, up.parent)
  return up?.id ?? null
}
/** Where something with this parent stands at a time, before its own place is added. */
export function parentPlace(scene: Scene, parent: string | null, t: number): Mat {
  let place = identity
  for (let l = layerIn(scene, parent); l; l = layerIn(scene, l.parent)) place = multiply(localMatrix(l.transform, t - l.start), place)
  return place
}
/** Changes a number, or the number of every keyframe. */
export const mapped = (a: Anim<number>, f: (v: number) => number): Anim<number> => (isKeyed(a) ? { keys: a.keys.map((k) => ({ ...k, v: tidy(f(k.v)) })) } : tidy(f(a as number)))
const AXES = ['x', 'y', 'z'] as const
/** What a layer needs to look the same at time t when it moves from one parent to another. Its path is carried over keyframe by keyframe. */
function carried(l: Layer, from: Mat, to: Mat, t: number): Partial<Transform> {
  const back = inverse(to), tr = l.transform, own = t - l.start
  if (!back) return {}
  const by = multiply(back, from), m = multiply(by, localMatrix(tr, own)), now = (k: keyof Transform) => valueAt(tr[k], own), out: Partial<Transform> = {}

  const keys = AXES.flatMap((k) => (isKeyed(tr[k]) ? tr[k].keys : [])), times = [...new Set(keys.map((k) => k.t))].sort((a, b) => a - b)
  const at = (s: number) => project(by, valueAt(tr.x, s), valueAt(tr.y, s), valueAt(tr.z, s))
  AXES.forEach((k, n) => {
    const path = times.map((s) => ({ t: s, v: tidy(at(s)[n]!), ease: ((isKeyed(tr[k]) && tr[k].keys.find((x) => x.t === s)) || keys.find((x) => x.t === s)!).ease }))
    out[k] = path.some((x) => Math.abs(x.v - path[0]!.v) > near) ? { keys: path } : tidy(at(own)[n]!)
  })
  const long = (c: number) => Math.hypot(m[c]!, m[c + 4]!, m[c + 8]!), was = [now('scaleX'), now('scaleY')] as const
  const sx = long(0) * (was[0] < 0 ? -1 : 1), turned = m[0]! * m[5]! - m[1]! * m[4]!, sy = long(1) * (Math.sign(turned * sx) || 1), scaled = (k: 'scaleX' | 'scaleY', old: number, next: number) => {
    if (Math.abs(old) > near && Math.abs(next / old - 1) > near) out[k] = mapped(tr[k], (v) => (v * next) / old)
  }
  const angle = (k: 'rotation' | 'rotateX' | 'rotateY', radians: number) => {
    const d = ((((radians * 180) / Math.PI - now(k) + 180) % 360) + 360) % 360 - 180
    if (Math.abs(d) > 1e-4) out[k] = mapped(tr[k], (v) => v + d)
  }
  if (!sx || !sy) return out
  const r = [m[0]! / sx, m[1]! / sy, m[4]! / sx, m[5]! / sy, m[8]! / sx, m[9]! / sy] as const
  const flat = Math.abs(r[4]) < near && Math.abs(r[5]) < near
  // Seen from behind only a tilted layer has its corners the other way round; a flat one is mirrored.
  scaled('scaleX', was[0], sx)
  scaled('scaleY', was[1], flat ? sy : long(1) * (was[1] < 0 ? -1 : 1))
  angle('rotation', Math.atan2(r[2], r[0]))
  if (!flat) {
    angle('rotateY', Math.asin(clamp(-r[4], -1, 1)))
    angle('rotateX', Math.atan2(r[5], r[0] * r[3] - r[1] * r[2]))
  }
  return out
}
/** Puts layers right behind `before` in the scene's order, or in front of everything. */
function reorder(scene: Scene, ids: string[], before: string | null): Command[] {
  const list = scene.layers.map((l) => l.id)
  return ids.flatMap((id): Command[] => {
    const old = list.indexOf(id)
    list.splice(old, 1)
    const index = before === null ? list.length : list.indexOf(before)
    list.splice(index, 0, id)
    return index === old ? [] : [{ op: 'moveLayer', layer: id, index }]
  })
}
/** Moves layers into a group, or out of all groups, right behind `before`. At time t they stay where they are on screen. */
export function into(p: Project, ids: string[], to: string | null, before: string | null, t: number): Command[] {
  const scene = sceneOf(p, ids[0])
  if (!scene) return []
  const place = parentPlace(scene, to, t)
  return [
    ...ids.flatMap((id): Command[] => {
      const l = layerIn(scene, id)!
      return groupAround(scene, l) === to ? [] : [{ op: 'setLayer', layer: id, set: { parent: to, transform: carried(l, parentPlace(scene, l.parent, t), place, t) } }]
    }),
    ...reorder(scene, ids, before),
  ]
}
/** Puts layers into a new group, whose centre is at `at` in the space of the group around them. */
export function group(p: Project, chosen: string[], t: number, at: [number, number] = [0, 0]): Made {
  const scene = sceneOf(p, chosen[0])
  if (!scene) return NONE
  const top = new Set(tops(scene, chosen)), layers = scene.layers.filter((l) => top.has(l.id)), around = groupAround(scene, layers[0]!), parent = layers.every((l) => groupAround(scene, l) === around) ? around : null
  const id = freshId(idsOf(p), 'group'), next = multiply(parentPlace(scene, parent, t), translate(...at))
  return {
    ids: [id],
    commands: [
      { op: 'addLayer', scene: scene.id, index: scene.layers.indexOf(layers.at(-1)!) + 1, layer: { type: 'group', id, name: 'Group', parent, transform: { x: tidy(at[0]), y: tidy(at[1]) } } },
      ...layers.map((l): Command => ({ op: 'setLayer', layer: l.id, set: { parent: id, transform: carried(l, parentPlace(scene, l.parent, t), next, t) } })),
    ],
  }
}
/** Takes groups apart. What was in them keeps its place at time t, and is seen only while its group was. `ids` are the layers that were inside. */
export function ungroup(p: Project, ids: string[], t: number): Made {
  const scene = sceneOf(p, ids[0]), groups = scene?.layers.filter((l) => l.type === 'group' && ids.includes(l.id)) ?? []
  const inside = (g: Layer) => scene!.layers.filter((l) => l.parent === g.id)
  return {
    ids: groups.flatMap((g) => inside(g).map((l) => l.id)),
    commands: inTurn(p, groups.flatMap((g) => [
      ...inside(g).flatMap((l) => [
        (q: Project) => (l.start < g.start && l.end > g.start ? trim(q, l.id, 'start', g.start) : []),
        (q: Project) => (l.end > g.end && l.start < g.end ? trim(q, l.id, 'end', g.end) : []),
      ]),
      (q: Project) => {
        const now = sceneOf(q, g.id)!, from = parentPlace(now, g.id, t), to = parentPlace(now, g.parent, t), left = inside(g)
        return [
          ...left.map((l): Command => ({ op: 'setLayer', layer: l.id, set: { parent: g.parent, transform: carried(layerIn(now, l.id)!, from, to, t) } })),
          ...reorder(now, left.map((l) => l.id), g.id),
        ]
      },
      (q: Project) => remove(q, [g.id], t),
    ])),
  }
}
/** Deletes layers and what is in their groups. Layers that only hang on them stay, and what took its shape from them is whole again. */
export function remove(p: Project, ids: string[], t: number): Command[] {
  const scene = sceneOf(p, ids[0])
  if (!scene) return []
  const gone = new Set(ids)
  for (let before = 0; before !== gone.size; ) {
    before = gone.size
    for (const l of scene.layers) if (l.parent && gone.has(l.parent) && layerIn(scene, l.parent)!.type === 'group') gone.add(l.id)
  }
  const free = (id: string | null): string | null => (id !== null && gone.has(id) ? free(layerIn(scene, id)!.parent) : id)
  return [
    ...scene.layers.filter((l) => !gone.has(l.id)).flatMap((l): Command[] => {
      const up = free(l.parent), set = {
        ...(up !== l.parent && { parent: up, transform: carried(l, parentPlace(scene, l.parent, t), parentPlace(scene, up, t), t) }),
        ...(l.matte && gone.has(l.matte.layer) && { matte: null }),
      }
      return Object.keys(set).length ? [{ op: 'setLayer', layer: l.id, set }] : []
    }),
    // Layers that need each other can only go when nothing uses them any more.
    ...scene.layers.filter((l) => gone.has(l.id) && l.matte).map((l): Command => ({ op: 'setLayer', layer: l.id, set: { matte: null } })),
    ...tops(scene, [...gone]).map((id): Command => ({ op: 'removeLayer', layer: id })),
  ]
}
