import { into, slide, tops, trim, withContents } from '../../../document/arrange.ts'
import type { Command } from '../../../document/commands.ts'
import type { Layer, Marker, MoveUse, Scene, Sound } from '../../../document/schema.ts'
import { drag } from '../drag.ts'
import { list } from '../setting.ts'
import { lengthsOf, marks, selectSound, setMarker, setSound } from '../sound/sounds.ts'
import { change, draft, get, project, select, setTime } from '../state.ts'
import { tellLong } from './edit.ts'
import { type Row, snapTo, times } from './view.ts'

const REACH = 6
/** What the timeline needs to know to follow the pointer. `guide` shows the time that something snapped to. */
export type Lanes = { scene: Scene; /** Where the scene starts in the project. */ start: number; px: number; guide(t: number | null): void }

/** Selects like everywhere: ⇧ adds, and a press on something selected keeps the rest for a drag. */
function choose(e: React.PointerEvent, id: string) {
  const before = get().selection, was = before.includes(id)
  if (!was) select(e.shiftKey ? [...before, id] : [id])
  return () => (e.shiftKey && was ? select(before.filter((x) => x !== id)) : !e.shiftKey && was && before.length > 1 && select([id]))
}
/** Drags along the time, on whole frames or onto what is near. */
function along(e: React.PointerEvent, v: Lanes, edges: number[], moving: string[], make: (dt: number) => Command[], label: string, click?: () => void, /** The sound or marker that moves. */ own?: string) {
  const s = get(), p = project(s)!, targets = times(v.scene, new Set(withContents(v.scene, moving).map((l) => l.id)), s.t - v.start, marks(p, v.start, own))
  drag(e, {
    move(dx, _dy, m) {
      const to = snapTo(edges, dx / v.px, targets, s.snap && !m.metaKey ? REACH / v.px : 0, p.fps)
      v.guide(to.at)
      draft(make(to.dt), label)
    },
    click, cancel: () => v.guide(null),
  })
  addEventListener('pointerup', () => v.guide(null), { once: true })
}
const free = (v: Lanes) => tops(v.scene, get().selection.filter((id) => v.scene.layers.some((l) => l.id === id && !l.locked)))

export function pressBar(e: React.PointerEvent, v: Lanes, l: Layer) {
  if (e.button !== 0) return
  const click = choose(e, l.id), p = project()!, ids = free(v)
  if (l.locked) return click()
  along(e, v, [l.start, l.end], ids, (dt) => slide(p, ids, dt), `Move ${list(ids.map((id) => v.scene.layers.find((x) => x.id === id)!))}`, click)
}
export function pressSide(e: React.PointerEvent, v: Lanes, l: Layer, side: 'start' | 'end') {
  if (e.button !== 0) return
  e.stopPropagation()
  const click = choose(e, l.id), p = project()!, layers = v.scene.layers.filter((x) => !x.locked && get().selection.includes(x.id))
  if (l.locked) return click()
  if (side === 'end') addEventListener('pointerup', () => setTimeout(() => tellLong(layers)), { once: true })
  along(e, v, [l[side]], [l.id], (dt) => layers.flatMap((x) => trim(p, x.id, side, x[side] + dt)), `Trim ${list(layers)}`, click)
}
export function pressMove(e: React.PointerEvent, v: Lanes, l: Layer, use: MoveUse, name: string, part: 'all' | 'start' | 'end') {
  if (e.button !== 0) return
  e.stopPropagation()
  const click = choose(e, l.id), least = 1 / project()!.fps, from = l.start + use.at, to = from + use.duration
  if (l.locked) return click()
  const next = (dt: number): Partial<MoveUse> => {
    if (part === 'all') return { at: use.at + dt }
    const by = part === 'start' ? Math.min(dt, use.duration - least) : Math.max(dt, least - use.duration)
    return part === 'start' ? { at: use.at + by, duration: use.duration - by } : { duration: use.duration + by }
  }
  along(e, v, part === 'all' ? [from, to] : part === 'start' ? [from] : [to], [l.id], (dt) => [{ op: 'setLayer', layer: l.id, set: { moves: { [use.id]: next(dt) } } }], `Move “${name}” of ${list([l])}`, click)
}

const tidy = (n: number) => Number(n.toFixed(4))
export function pressSound(e: React.PointerEvent, v: Lanes, s: Sound, part: 'all' | 'start' | 'end') {
  if (e.button !== 0) return
  e.stopPropagation()
  selectSound(s.id)
  const p = project()!, long = lengthsOf(s), least = 1 / p.fps, name = s.name || s.id, from = s.at - v.start
  if (!long) return
  const { seconds, file } = long, make = (dt: number): Partial<Sound> => {
    if (part === 'all') return { at: tidy(Math.max(0, s.at + dt)) }
    if (part === 'end') return { duration: tidy(Math.max(least, Math.min(file - s.from, seconds + dt))) }
    const by = Math.max(-s.at, -s.from, Math.min(dt, seconds - least))
    return { at: tidy(s.at + by), from: tidy(s.from + by), ...(s.duration !== null && { duration: tidy(s.duration - by) }) }
  }
  along(e, v, part === 'all' ? [from, from + seconds] : [part === 'start' ? from : from + seconds], [], (dt) => [setSound(p, s, make(dt))], `${part === 'all' ? 'Move' : 'Trim'} “${name}”`, undefined, s.id)
}
export function pressMarker(e: React.PointerEvent, v: Lanes, m: Marker) {
  if (e.button !== 0) return
  e.stopPropagation()
  along(e, v, [m.t - v.start], [], (dt) => [setMarker(m, { t: tidy(Math.max(0, m.t + dt)) })], `Move ${m.name ? `marker “${m.name}”` : 'a marker'}`, () => setTime(m.t), m.id)
}

// ---------- rows
export type Drop = { /** The group it goes into. */ group: string | null; /** It goes right behind this layer; null is in front of everything. */ before: string | null; /** The line between rows, or the row that takes it. */ row: number; into: boolean; depth: number }
/** Where layers land when they are dropped at a height, counted in rows from the top. */
export function dropAt(scene: Scene, rows: Row[], y: number, moving: ReadonlySet<string>): Drop | null {
  const n = Math.max(0, Math.min(rows.length - 1, Math.floor(y))), row = rows[n], order = scene.layers.map((l) => l.id)
  if (!row) return null
  if (y >= rows.length) return { group: null, before: order.find((id) => !moving.has(id)) ?? null, row: rows.length, into: false, depth: 0 }
  const l = scene.layers.find((x) => x.id === row.layer)!, part = y - n, inner = row.kind !== 'layer'
  const group = (depth: number) => {
    // The group around a row is the nearest one above it that is less deep.
    for (let i = n; i >= 0; i--) if (rows[i]!.kind === 'layer' && rows[i]!.depth < depth) return rows[i]!.id
    return null
  }
  if (l.type === 'group' && (inner || (part > 0.25 && (part < 0.75 || row.open)))) return moving.has(l.id) ? null : { group: l.id, before: null, row: rows.findIndex((r) => r.kind === 'layer' && r.id === l.id), into: true, depth: row.depth }
  const depth = rows.find((r) => r.kind === 'layer' && r.id === l.id)!.depth, at = group(depth), front = !inner && part < 0.5
  let before = front ? order.indexOf(l.id) + 1 : order.indexOf(l.id)
  while (moving.has(order[before]!)) before++
  return at !== null && moving.has(at) ? null : { group: at, before: order[before] ?? null, row: front ? n : n + 1, into: false, depth }
}
/** Drags rows to another place in the order, or into a group. */
export function pressName(e: React.PointerEvent, v: Lanes, rows: Row[], id: string, height: (y: number) => number, show: (d: Drop | null) => void) {
  if (e.button !== 0) return
  const click = choose(e, id), p = project()!, ids = free(v), sorted = v.scene.layers.filter((l) => ids.includes(l.id)), moving = new Set(withContents(v.scene, ids).map((l) => l.id))
  let drop: Drop | null = null
  drag(e, {
    move: (_dx, _dy, m) => show((drop = sorted.length ? dropAt(v.scene, rows, height(m.clientY), moving) : null)),
    end() {
      show(null)
      const commands = drop ? into(p, sorted.map((l) => l.id), drop.group, drop.before, get().t - v.start) : []
      if (commands.length) void change(commands, `Move ${list(sorted)}${drop!.into ? ` into ${list([v.scene.layers.find((l) => l.id === drop!.group)!])}` : ''}`)
    },
    click, cancel: () => show(null),
  })
}
