import { valueOf } from './settings.ts'
import { allScenes, type Layer, lentLayers, type Marker, OVERLAY, type Project, type Scene, type Sound } from './schema.ts'

/*
 * What you changed by hand is remembered in `yours`, on each layer, scene, sound and marker, as paths such as "transform.x" or "moves.in.params.blur".
 * "*" stands for all of it. Claude may work around these paths but not change them without asking.
 */
const IGNORED = ['id', 'name', 'hidden', 'locked', 'yours', 'layers']

type Bag = Record<string, unknown>
const isBag = (v: unknown): v is Bag => typeof v === 'object' && v !== null && !Array.isArray(v)
const isList = (v: unknown): v is (Bag & { id: string })[] => Array.isArray(v) && v.every((x) => isBag(x) && typeof x.id === 'string')
const same = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i]))
  return isBag(a) && isBag(b) && Object.keys({ ...a, ...b }).every((k) => same(a[k], b[k]))
}

function compare(a: unknown, b: unknown, path: string): string[] {
  if (same(a, b)) return []
  const at = (k: string) => (path ? `${path}.${k}` : k)
  if (isBag(a) && isBag(b) && !('keys' in a) && !('keys' in b) && a.kind === b.kind)
    return Object.keys({ ...a, ...b }).filter((k) => path || !IGNORED.includes(k)).flatMap((k) => compare(a[k], b[k], at(k)))
  if (isList(a) && isList(b)) {
    const ids = [...new Set([...a, ...b].map((x) => x.id))], both = (l: typeof a) => l.map((x) => x.id).filter((id) => a.some((x) => x.id === id) && b.some((x) => x.id === id))
    if (!same(both(a), both(b))) return [path]
    return ids.flatMap((id) => compare(a.find((x) => x.id === id), b.find((x) => x.id === id), at(id)))
  }
  return [path]
}
/** The settings in which two versions of a layer or a scene differ; "*" when one of them is missing. Animated values, and fills of another kind, count as one setting. */
export function changedPaths(a: object | undefined, b: object | undefined): string[] {
  return a && b ? compare(a, b, '') : a || b ? ['*'] : []
}

/** True when a mark covers a path. */
export const holds = (outer: string, inner: string) => outer === '*' || outer === inner || inner.startsWith(`${outer}.`)
const layersOf = (p: Project) => new Map(allScenes(p).flatMap((s) => s.layers.map((l) => [l.id, { l, s }] as const)))
/** A layer that lasts to the end of its scene keeps doing so when the scene gets another length. Nobody changed the layer itself. */
const follows = (a: { l: Layer; s: Scene }, b: { l: Layer; s: Scene }) => a.l.end === a.s.duration && b.l.end === b.s.duration

/** The overlay is always as long as the video; nobody sets that. */
const sceneChanges = (a: Scene | undefined, b: Scene | undefined) => changedPaths(a, b).filter((x) => !(x === 'duration' && a?.id === OVERLAY))

/** What belongs to the whole video. */
const loose = (p: Project): (Sound | Marker)[] => [...(p.audio.music ? [p.audio.music] : []), ...p.audio.sounds, ...p.markers]
const twin = (p: Project, x: Sound | Marker) => loose(p).find((y) => y.id === x.id && 'asset' in y === 'asset' in x)

export type Clash = { id: string; name: string; path: string; from: unknown; to: unknown; locked: boolean }
/** What in a change by Claude touches something locked or something of yours. */
export function clashes(before: Project, after: Project): Clash[] {
  const out: Clash[] = [], now = layersOf(after)
  const find = (a: Layer | Scene | Sound | Marker, b: Layer | Scene | Sound | Marker | undefined, paths: string[], locked: boolean, fixed: string[]) => {
    // A layer that was removed and made again comes back without its marks.
    const lost = a.yours.some((m) => !b?.yours.includes(m))
    for (const path of a.yours.length && lost ? ['*'] : paths)
      if (locked || (a.yours.length && (path === '*' || fixed.includes(path) || a.yours.some((m) => holds(m, path) || holds(path, m)))))
        out.push({ id: a.id, name: a.name, path, from: valueOf(a, path), to: valueOf(b, path), locked })
  }
  for (const s of allScenes(before)) {
    const next = allScenes(after).find((x) => x.id === s.id)
    find(s, next, sceneChanges(s, next), s.locked, [])
    for (const l of s.layers) {
      const is = now.get(l.id), locked = l.locked || s.locked
      const longer = is && is.l.end > l.end && follows({ l, s }, is)
      find(l, is?.l, changedPaths(l, is?.l).filter((x) => !(x === 'end' && longer)), locked, ['start', 'end', 'parent'])
      // A layer that serves as a matte is no longer drawn itself.
      const matted = (p: Project) => allScenes(p).some((x) => lentLayers(x.layers).has(l.id))
      if (locked && matted(after) && !matted(before)) out.push({ id: l.id, name: l.name, path: 'matte', from: undefined, to: undefined, locked })
    }
  }
  for (const x of loose(before)) {
    const next = twin(after, x)
    find(x, next, changedPaths(x, next), false, [])
  }
  return out
}

function mark<T extends Layer | Scene | Sound | Marker>(x: T, paths: string[]): T {
  const fresh = paths.filter((p) => !x.yours.some((m) => holds(m, p)))
  return fresh.length ? { ...x, yours: [...x.yours.filter((m) => !fresh.some((p) => holds(p, m))), ...fresh] } : x
}
/** Remembers what you changed between two versions. */
export function markYours(before: Project, after: Project): Project {
  const old = layersOf(before)
  const marked = (s: Scene): Scene => mark({
    ...s,
    layers: s.layers.map((l) => {
      const was = old.get(l.id), stretched = was && follows(was, { l, s })
      return mark(l, changedPaths(was?.l, l).filter((x) => !(x === 'end' && stretched)))
    }),
  }, sceneChanges(allScenes(before).find((x) => x.id === s.id), s))
  const own = <T extends Sound | Marker>(x: T): T => mark(x, changedPaths(twin(before, x), x)), { music, sounds } = after.audio
  return { ...after, audio: { music: music && own(music), sounds: sounds.map(own) }, markers: after.markers.map(own), scenes: after.scenes.map(marked), overlay: marked(after.overlay) }
}

const short = (v: unknown): string => {
  if (v === undefined) return 'nothing'
  if (isBag(v) && 'keys' in v) return 'an animation'
  const text = JSON.stringify(v)
  return text.length > 60 ? `${text.slice(0, 60)}…` : text
}
/** One line for Claude. */
export const describeClash = (c: Clash) =>
  c.path === '*' ? `"${c.id}": would be removed or replaced` : c.path === 'matte' && c.to === undefined ? `"${c.id}": would become a matte` : `"${c.id}" ${c.path}: ${short(c.from)} now, ${short(c.to)} in your change`
