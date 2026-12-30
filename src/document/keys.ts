import { isKeyed, valueAt } from '../engine/animate.ts'
import type { Anim, Ease } from './schema.ts'

const SMOOTH: Ease = { bezier: [0.65, 0, 0.35, 1] }
export type Key<T> = { t: number; v: T; ease: Ease }
type Keys<T> = Key<T>[]
/** Two times count as the same when they are less than half a frame apart. */
const near = (a: number, b: number, fps: number) => Math.abs(a - b) < 0.5 / fps
const inOrder = <T,>(keys: Keys<T>): Anim<T> => ({ keys: keys.toSorted((a, b) => a.t - b.t) })
const keysOf = <T,>(a: Anim<T>): Keys<T> => (isKeyed(a) ? a.keys : [])

/** The keyframe at a time, which is measured from the start of the layer, as everywhere here. */
export const keyAt = <T,>(a: Anim<T>, t: number, fps: number) => keysOf(a).find((k) => near(k.t, t, fps))

/** A plain value stays plain; an animated one gets a keyframe at t. */
export function setAt<T>(a: Anim<T>, t: number, v: T, fps: number): Anim<T> {
  if (!isKeyed(a)) return v
  const there = keyAt(a, t, fps)
  if (there) return { keys: a.keys.map((k) => (k === there ? { ...k, v } : k)) }
  return inOrder([...a.keys, { t, v, ease: (a.keys.findLast((k) => k.t < t) ?? a.keys[0]!).ease }])
}
/** Adds a keyframe with the value of that moment, or removes the one that is there. Without the last keyframe the value is plain again. */
export function toggleKey<T extends number | string | [number, number]>(a: Anim<T>, t: number, fps: number): Anim<T> {
  if (!isKeyed(a)) return { keys: [{ t, v: a as T, ease: SMOOTH }] }
  const there = keyAt(a, t, fps)
  if (!there) return setAt(a, t, valueAt(a, t), fps)
  return a.keys.length === 1 ? there.v : { keys: a.keys.filter((k) => k !== there) }
}
/** Changes the keyframes at these times one by one. A changed keyframe replaces one that it lands on. */
export function mapKeys<T>(a: Anim<T>, times: number[], make: (k: Key<T>, index: number) => Key<T>, fps: number): Anim<T> {
  if (!isKeyed(a)) return a
  const which = a.keys.map((k) => times.findIndex((t) => near(k.t, t, fps)))
  return addKeys({ keys: a.keys.filter((_, i) => which[i] === -1) }, a.keys.flatMap((k, i) => (which[i] === -1 ? [] : [make(k, which[i]!)])), fps)
}
export const moveKeys = <T,>(a: Anim<T>, times: number[], dt: number, fps: number) => mapKeys(a, times, (k) => ({ ...k, t: k.t + dt }), fps)
export const setEase = <T,>(a: Anim<T>, times: number[], ease: Ease, fps: number) => mapKeys(a, times, (k) => ({ ...k, ease }), fps)
/** Adds whole keyframes, in the place of those that are there already. */
export const addKeys = <T,>(a: Anim<T>, more: Keys<T>, fps: number): Anim<T> => inOrder([...keysOf(a).filter((k) => !more.some((m) => near(m.t, k.t, fps))), ...more])
/** Takes keyframes away. When none is left, the value of the first one stays. */
export function removeKeys<T>(a: Anim<T>, times: number[], fps: number): Anim<T> {
  const left = keysOf(a).filter((k) => !times.some((t) => near(k.t, t, fps)))
  return !isKeyed(a) ? a : left.length ? { keys: left } : a.keys[0]!.v
}
