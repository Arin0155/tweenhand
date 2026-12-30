import type { Anim, Ease } from '../document/schema.ts'
import { mixPath } from '../document/shape-mix.ts'

function bezier(x1: number, y1: number, x2: number, y2: number, x: number): number {
  const at = (a: number, b: number, s: number) => ((1 - 3 * b + 3 * a) * s + (3 * b - 6 * a)) * s * s + 3 * a * s
  let lo = 0, hi = 1
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2
    if (at(x1, x2, mid) < x) lo = mid
    else hi = mid
  }
  return at(y1, y2, (lo + hi) / 2)
}

function spring(s: { stiffness: number; damping: number; mass: number }, p: number, seconds: number): number {
  const w = Math.sqrt(s.stiffness / s.mass), z = s.damping / (2 * Math.sqrt(s.stiffness * s.mass))
  const at = (t: number) => {
    if (z < 0.9999) {
      const d = w * Math.sqrt(1 - z * z)
      return 1 - Math.exp(-z * w * t) * (Math.cos(d * t) + ((z * w) / d) * Math.sin(d * t))
    }
    if (z < 1.0001) return 1 - Math.exp(-w * t) * (1 + w * t)
    const q = Math.sqrt(z * z - 1), a = -w * (z - q), b = -w * (z + q)
    return 1 - (b * Math.exp(a * t) - a * Math.exp(b * t)) / (b - a)
  }
  // The spring may still be moving when its time is up; spread what is left so it lands exactly.
  return at(p * seconds) + (1 - at(seconds)) * p ** 3
}

/** p runs 0..1 over `seconds`; only springs care how long that is. */
export function applyEase(e: Ease, p: number, seconds: number): number {
  if (p <= 0) return 0
  if (p >= 1) return 1
  if (e === 'linear') return p
  if (e === 'hold') return 0
  return 'bezier' in e ? bezier(...e.bezier, p) : spring(e.spring, p, seconds)
}

export type Rgba = [number, number, number, number]
export function parseColor(hex: string): Rgba {
  const n = (i: number) => parseInt(hex.slice(i, i + 2), 16) / 255
  return [n(1), n(3), n(5), hex.length > 7 ? n(7) : 1]
}
export const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
export const fromLinear = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)

function toLab([r, g, b]: Rgba): [number, number, number] {
  const [R, G, B] = [toLinear(r), toLinear(g), toLinear(b)]
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B)
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B)
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}
function fromLab([L, a, b]: number[]): [number, number, number] {
  const l = (L! + 0.3963377774 * a! + 0.2158037573 * b!) ** 3
  const m = (L! - 0.1055613458 * a! - 0.0638541728 * b!) ** 3
  const s = (L! - 0.0894841775 * a! - 1.291485548 * b!) ** 3
  return [
    fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ]
}
const hex = (c: number[]) => '#' + c.map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0')).join('')

export function mixColor(from: string, to: string, p: number): string {
  const a = parseColor(from), b = parseColor(to), A = toLab(a), B = toLab(b)
  if (p <= 0) return hex(a)
  if (p >= 1) return hex(b)
  return hex([...fromLab(A.map((x, i) => x + (B[i]! - x) * p)), a[3] + (b[3] - a[3]) * p])
}

export const isKeyed = <T>(a: Anim<T>): a is { keys: { t: number; v: T; ease: Ease }[] } => typeof a === 'object' && a !== null && Object.hasOwn(a, 'keys')

type Value = number | string | [number, number]
function mix(x: Value, y: Value, p: number): Value {
  if (typeof x === 'number') return x + ((y as number) - x) * p
  if (typeof x !== 'string') return [mix(x[0], (y as typeof x)[0], p), mix(x[1], (y as typeof x)[1], p)] as [number, number]
  return x.startsWith('#') ? mixColor(x, y as string, p) : mixPath(x, y as string, p)
}

export function valueAt<T extends Value>(a: Anim<T>, t: number): T {
  if (!isKeyed(a)) return a as T
  const k = a.keys
  let i = k.length - 1
  while (i > 0 && k[i]!.t > t) i--
  const from = k[i]!, to = k[i + 1]
  if (!to || t <= from.t) return mix(from.v, from.v, 0) as T
  const span = to.t - from.t
  return mix(from.v, to.v, applyEase(from.ease, (t - from.t) / span, span)) as T
}

/** Repeatable "random" 0..1 for a seed and any labels, independent of call order. */
export function seeded(seed: number, ...parts: (number | string)[]): number {
  let h = 0x811c9dc5
  for (const ch of `${seed}|${parts.join('|')}`) h = Math.imul(h ^ ch.codePointAt(0)!, 0x01000193)
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32
}
