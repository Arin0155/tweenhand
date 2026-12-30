import { isKeyed } from '../engine/animate.ts'
import type { Command } from './commands.ts'
import { addKeys, type Key, keyAt, mapKeys, removeKeys } from './keys.ts'
import { allLayers, type Anim, type Ease, type Layer, type Project } from './schema.ts'
import { setPaths, valueOf } from './settings.ts'

/** One keyframe: its layer, its setting and its time from the layer's start. */
export type KeyRef = { layer: string; path: string; t: number }
type Value = number | string
const layersOf = (p: Project) => new Map(allLayers(p).map((l) => [l.id, l] as const))
const animAt = (l: Layer | undefined, path: string) => valueOf(l, path) as Anim<Value> | undefined

/** Leaves out keyframes that no longer exist. Gives the same list back when nothing is gone. */
export function existing(p: Project, refs: KeyRef[]): KeyRef[] {
  const layers = layersOf(p)
  const there = refs.filter((r) => {
    const a = animAt(layers.get(r.layer), r.path)
    return a !== undefined && keyAt(a, r.t, p.fps) !== undefined
  })
  return there.length === refs.length ? refs : there
}
/** One command for each layer that has some of these keyframes. */
function change(p: Project, refs: KeyRef[], make: (a: Anim<Value>, mine: KeyRef[]) => Anim<Value>): Command[] {
  const layers = layersOf(p), found = existing(p, refs)
  return [...new Set(found.map((r) => r.layer))].map((layer) => {
    const mine = found.filter((r) => r.layer === layer), l = layers.get(layer)!
    return { op: 'setLayer', layer, set: setPaths([...new Set(mine.map((r) => r.path))].map((path) => [path, make(animAt(l, path)!, mine.filter((r) => r.path === path))])) }
  })
}
/** Changes these keyframes one by one; `index` is the place in the list. */
export const mapPicked = (p: Project, refs: KeyRef[], make: (k: Key<Value>, index: number) => Key<Value>) =>
  change(p, refs, (a, mine) => mapKeys(a, mine.map((r) => r.t), (k, i) => make(k, refs.indexOf(mine[i]!)), p.fps))
/** Moves them in time, and changes the values that are numbers. */
export const movePicked = (p: Project, refs: KeyRef[], dt: number, value: (v: number, ref: KeyRef) => number = (v) => v) =>
  mapPicked(p, refs, (k, i) => ({ ...k, t: k.t + dt, v: typeof k.v === 'number' ? value(k.v, refs[i]!) : k.v }))
export const removePicked = (p: Project, refs: KeyRef[]) => change(p, refs, (a, mine) => removeKeys(a, mine.map((r) => r.t), p.fps))
export const easePicked = (p: Project, refs: KeyRef[], ease: Ease) => mapPicked(p, refs, (k) => ({ ...k, ease }))

/** Copied keyframes. `at` counts from the first of them. */
export type TakenKeys = { layer: string; path: string; at: number; v: Value; ease: Ease }[]
export function takeKeys(p: Project, refs: KeyRef[]): TakenKeys {
  const layers = layersOf(p), all = existing(p, refs).map((r) => {
    const l = layers.get(r.layer)!, k = keyAt(animAt(l, r.path)!, r.t, p.fps)!
    return { layer: r.layer, path: r.path, at: l.start + k.t, v: k.v, ease: k.ease }
  })
  const first = Math.min(...all.map((k) => k.at))
  return all.map((k) => ({ ...k, at: k.at - first }))
}
/** Puts copied keyframes at time t of the scene: those of one layer into each layer of `to`, those of several into the layers they came from. */
export function pasteKeys(p: Project, taken: TakenKeys, to: string[], t: number): { commands: Command[]; refs: KeyRef[] } {
  const layers = layersOf(p), from = [...new Set(taken.map((k) => k.layer))], pairs = from.length === 1 && to.length ? to.map((id) => [from[0]!, id] as const) : from.map((id) => [id, id] as const)
  const commands: Command[] = [], refs: KeyRef[] = []
  for (const [source, id] of pairs) {
    const l = layers.get(id), mine = taken.filter((k) => k.layer === source && animAt(l, k.path) !== undefined), paths = [...new Set(mine.map((k) => k.path))]
    if (!l || !mine.length) continue
    const keys = (path: string) => mine.filter((k) => k.path === path).map((k) => ({ t: t + k.at - l.start, v: k.v, ease: k.ease }))
    commands.push({ op: 'setLayer', layer: id, set: setPaths(paths.map((path) => {
      const a = animAt(l, path)!
      return [path, addKeys(isKeyed(a) ? a : { keys: [] }, keys(path), p.fps)]
    })) })
    refs.push(...paths.flatMap((path) => keys(path).map((k) => ({ layer: id, path, t: k.t }))))
  }
  return { commands, refs }
}
