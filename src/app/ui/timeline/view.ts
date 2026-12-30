import type { Layer, Scene } from '../../../document/schema.ts'
import { valueOf } from '../../../document/settings.ts'
import { isKeyed } from '../../../engine/animate.ts'

export type Row = { kind: 'layer' | 'move' | 'letter' | 'property'; id: string; layer: string; depth: number; /** Null when there is nothing inside. */ open: boolean | null }

/** The paths of everything in a layer that has keyframes, in the order of the settings panel. */
export function animated(l: Layer): string[] {
  const out: string[] = []
  const look = (v: unknown, path: string) => {
    if (typeof v !== 'object' || v === null) return
    if (isKeyed(v as never)) out.push(path)
    else for (const [k, x] of Object.entries(v)) {
      const id = Array.isArray(v) ? (x as { id?: string } | null)?.id : k
      if (id !== undefined) look(x, path ? `${path}.${id}` : id)
    }
  }
  look(l, '')
  return out
}
/** When the keyframes of these settings are, in seconds of the scene. */
export function keyTimes(l: Layer, paths = animated(l)): number[] {
  const all = paths.flatMap((path) => (valueOf(l, path) as { keys?: { t: number }[] } | undefined)?.keys?.map((k) => k.t) ?? []).sort((a, b) => a - b)
  return all.filter((t, i) => i === 0 || t - all[i - 1]! > 1e-4).map((t) => t + l.start)
}

/** The rows of the timeline: the front layer first, and contents under their group. `only` holds the settings that were asked for, instead of everything that is animated. */
export function rowsOf(scene: Scene, open: ReadonlySet<string>, only: ReadonlyMap<string, readonly string[]> = new Map()): Row[] {
  const byId = new Map(scene.layers.map((l) => [l.id, l])), inside = new Map<string | null, Layer[]>(), rows: Row[] = []
  for (const l of scene.layers) {
    let up = byId.get(l.parent ?? '')
    while (up && up.type !== 'group') up = byId.get(up.parent ?? '')
    const group = up?.id ?? null
    inside.set(group, [...(inside.get(group) ?? []), l])
  }
  const add = (group: string | null, depth: number) => {
    for (const l of (inside.get(group) ?? []).toReversed()) {
      const asked = only.get(l.id), paths = asked ?? animated(l), more = l.moves.length + paths.length + (inside.get(l.id)?.length ?? 0) > 0, isOpen = more && open.has(l.id)
      rows.push({ kind: 'layer', id: l.id, layer: l.id, depth, open: more ? isOpen : null })
      if (!isOpen) continue
      if (!asked) for (const m of l.moves) rows.push({ kind: 'move', id: m.id, layer: l.id, depth: depth + 1, open: null })
      const letters = new Map<string, string[]>()
      for (const id of paths) {
        const letter = /^letters\.[^.]+/.exec(id)?.[0]
        if (letter) letters.set(letter, [...(letters.get(letter) ?? []), id])
        else rows.push({ kind: 'property', id, layer: l.id, depth: depth + 1, open: null })
      }
      for (const [id, own] of letters) {
        const isOpen = open.has(`${l.id}/${id}`)
        rows.push({ kind: 'letter', id, layer: l.id, depth: depth + 1, open: isOpen })
        if (isOpen) for (const path of own) rows.push({ kind: 'property', id: path, layer: l.id, depth: depth + 2, open: null })
      }
      add(l.id, depth + 1)
    }
  }
  add(null, 0)
  return rows
}
export const rowKey = (r: Row) => (r.kind === 'layer' ? r.id : `${r.layer}/${r.id}`)

/** What can be snapped to, in seconds of the scene: `more`, the playhead, the ends of the scene, and the edges, moves and keyframes of the layers that do not move along. */
export const times = (scene: Scene, moving: ReadonlySet<string>, playhead: number, more: number[] = []): number[] =>
  [...more, 0, scene.duration, playhead, ...scene.layers.filter((l) => !moving.has(l.id)).flatMap((l) => [l.start, l.end, ...keyTimes(l), ...l.moves.flatMap((m) => [l.start + m.at, l.start + m.at + m.duration])])]
/** Turns a distance in time into one that puts an edge on something near it, or else the first edge on a whole frame. */
export function snapTo(edges: number[], dt: number, targets: number[], reach: number, fps: number): { dt: number; at: number | null } {
  let best = { off: reach, at: null as number | null }
  for (const at of targets) for (const edge of edges) if (Math.abs(at - edge - dt) < Math.abs(best.off)) best = { off: at - edge - dt, at }
  return best.at === null ? { dt: Math.round((edges[0]! + dt) * fps) / fps - edges[0]!, at: null } : { dt: dt + best.off, at: best.at }
}

/** Round distances for the lines of the ruler: `big` ones carry a number. */
export function ruler(px: number, fps: number): { small: number; big: number } {
  const small = [1 / fps, 0.1, 0.2, 0.5, 1, 2, 5, 10, 30, 60].find((s) => s * px >= 8) ?? 300, big = [0.1, 0.5, 1, 2, 5, 10, 30, 60, 300].find((s) => s * px >= 52 && s >= small) ?? 600
  return { small, big }
}
