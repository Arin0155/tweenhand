import { copy, tops as topsIn } from '../../../document/arrange.ts'
import type { Command } from '../../../document/commands.ts'
import { setAt } from '../../../document/keys.ts'
import { allLayers, allScenes, type Anim, type Layer, type Project } from '../../../document/schema.ts'
import { setPath, valueOf } from '../../../document/settings.ts'
import { valueAt } from '../../../engine/animate.ts'
import type { Pt, Quad } from '../../../engine/render.ts'
import { drag } from '../drag.ts'
import { command, list, ownTime } from '../setting.ts'
import { commit, draft, get, project, select, set, shownZoom, stop } from '../state.ts'
import { openPoints } from './points.ts'
import { bounds, flat, groupsOf, type Guide, hit, inside, onPlane, ownPlace, pickable, resize, snap, toParent, turnBy } from './geometry.ts'

const REACH = 6
/** What the preview shows on top of the picture while the pointer does something. */
export type Live = { hover: string | null; guides: Guide[]; box: [number, number, number, number] | null }
export const NOTHING: Live = { hover: null, guides: [], box: null }
type Show = (x: Partial<Live>) => void

const layerOf = (p: Project, id: string) => allLayers(p).find((l) => l.id === id)!
const round = (v: number, by: number) => Math.round(v / by) * by
const clean = (v: number, by: number) => Number(round(v, by).toFixed(4))
/** Leaves out layers that move along anyway because something they hang on is selected too. */
const tops = (p: Project, ids: string[]) => allScenes(p).flatMap((s) => topsIn(s, ids))
/** Changes numbers of one layer at the playhead: an animated one gets a keyframe there. Leaves out what stays the same. */
function put(p: Project, l: Layer, values: Record<string, number>, as = l.id): Command[] {
  const time = ownTime({ kind: 'layer', p, t: get().t }, l)
  return Object.entries(values).flatMap(([path, v]) => {
    const raw = valueOf(l, path) as Anim<number>
    return Math.abs(valueAt(raw, time) - v) < 1e-4 ? [] : [command('layer', { ...l, id: as }, setPath(path, setAt(raw, time, v, p.fps)))]
  })
}
const now = (p: Project, l: Layer, path: string) => valueAt(valueOf(l, path) as Anim<number>, ownTime({ kind: 'layer', p, t: get().t }, l))

/** Moves layers by a distance on the frame. `exact` keeps fractions, for a place that something snapped to. */
function moveCommands(p: Project, quads: Quad[], ids: string[], delta: Pt, exact: [boolean, boolean] = [false, false], as = (id: string) => id): Command[] {
  return ids.flatMap((id) => {
    const l = layerOf(p, id), q = quads.find((x) => x.id === id), at: Pt = [now(p, l, 'transform.x'), now(p, l, 'transform.y')]
    const [dx, dy] = q ? toParent(q.parent, at, delta) : delta
    // Whole pixels read best, unless one is a large step on the frame.
    const from = q && flat(q.parent, ...at), next = q && flat(q.parent, at[0] + 1, at[1]), grain = from && next && Math.hypot(next[0] - from[0], next[1] - from[1]) > 1.5 ? 0.1 : 1
    return put(p, l, { 'transform.x': Math.abs(dx) < 1e-3 ? at[0] : clean(at[0] + dx, exact[0] ? 0.01 : grain), 'transform.y': Math.abs(dy) < 1e-3 ? at[1] : clean(at[1] + dy, exact[1] ? 0.01 : grain) }, as(id))
  })
}

// ---------- arrow keys
let nudged: { p: Project; quads: Quad[]; ids: string[]; by: Pt } | null = null
/** Holding an arrow key moves on and on; letting it go saves it as one step. */
export function nudge(dx: number, dy: number) {
  const s = get(), p = project()!
  nudged ??= { p, quads: s.quads, ids: tops(p, s.selection.filter((id) => !layerOf(p, id).locked)), by: [0, 0] }
  if (!nudged.ids.length) return
  nudged.by = [nudged.by[0] + dx, nudged.by[1] + dy]
  draft(moveCommands(nudged.p, nudged.quads, nudged.ids, nudged.by), `Move ${list(nudged.ids.map((id) => layerOf(p, id)))}`)
}
export function endNudge() {
  if (nudged) void commit()
  nudged = null
}

// ---------- the pointer
export function framePoint(e: { clientX: number; clientY: number }, frame: Element): Pt {
  const r = frame.getBoundingClientRect(), k = shownZoom()
  return [(e.clientX - r.x - r.width / 2) / k, (e.clientY - r.y - r.height / 2) / k]
}
/** The group whose contents you are working on: the one around what is selected. */
export const openGroup = (p: Project, selection: string[]): string | null => (selection[0] ? (groupsOf(p, selection[0]).at(-1) ?? null) : null)
export const handlePoint = (q: Quad, n: number): Pt => {
  const [l, t, r, b] = q.box, cx = (l + r) / 2, cy = (t + b) / 2
  return flat(ownPlace(q), ...([[l, t], [r, t], [r, b], [l, b], [cx, t], [r, cy], [cx, b], [l, cy]][n] as Pt)) ?? q.anchor
}
/** What something can snap to: the layers next to it, on the same level. */
function neighbours(p: Project, quads: Quad[], ids: string[]): Quad[] {
  const level = groupsOf(p, ids[0]!).join()
  return quads.filter((q) => !ids.includes(q.id) && groupsOf(p, q.id).join() === level)
}

export function press(e: React.PointerEvent, frame: Element, show: Show) {
  const s = get(), p = project(s), handle = (e.target as Element).closest<SVGElement>('[data-handle]')?.dataset.handle, at = framePoint(e, frame)
  if (!p || e.button !== 0) return
  if (s.playing) return void stop()
  show({ hover: null })
  const one = s.quads.find((q) => q.id === s.selection[0])
  if (handle && one) return handle === 'turn' ? turn(e, p, one, at) : grow(e, p, one, Number(handle), show)
  const before = s.selection, open = openGroup(p, before), all = pickable(s.quads, p, open), k = shownZoom(), id = hit(s.quads, at, p, open)
  // What is selected goes along with the drag, also when something lies over it.
  const held = e.shiftKey ? undefined : all.find((x) => before.includes(x.pick) && inside(x.quad, at))?.pick
  if (id) return moveSelected(e, p, held ?? id, id, show)

  drag(e, {
    move(dx, dy) {
      const box = [Math.min(at[0], at[0] + dx / k), Math.min(at[1], at[1] + dy / k), Math.max(at[0], at[0] + dx / k), Math.max(at[1], at[1] + dy / k)] as [number, number, number, number]
      const touched = all.filter(({ quad }) => {
        const [l, t, r, b] = bounds([quad])
        return l < box[2] && r > box[0] && t < box[3] && b > box[1]
      })
      show({ box })
      select([...(e.shiftKey ? before : []), ...touched.map((x) => x.pick)])
    },
    end: () => show({ box: null }),
    click: () => !e.shiftKey && select([]),
    cancel: () => (show({ box: null }), select(before)),
  })
}

function moveSelected(e: React.PointerEvent, p: Project, id: string, top: string, show: Show) {
  const before = get().selection, was = before.includes(id), k = shownZoom(), quads = get().quads
  if (!was) select(e.shiftKey ? [...before, id] : [id])
  const ids = tops(p, get().selection), own = quads.filter((q) => ids.includes(q.id)), others = neighbours(p, quads, ids), names = list(ids.map((x) => layerOf(p, x)))
  let made: ReturnType<typeof copy> | null = null, copying = false
  drag(e, {
    move(dx, dy, m) {
      let by: Pt = [dx / k, dy / k]
      if (m.shiftKey) by = Math.abs(dx) > Math.abs(dy) ? [by[0], 0] : [0, by[1]]
      let guides: Guide[] = []
      if (get().snap && !m.metaKey && own.length) {
        const [l, t, r, b] = bounds(own), found = snap({ corners: [[l + by[0], t + by[1]], [r + by[0], t + by[1]], [r + by[0], b + by[1]], [l + by[0], b + by[1]]] }, others, [p.width, p.height], REACH / k)
        guides = found.guides.filter((g) => !m.shiftKey || (g.axis === 'x') === (by[0] !== 0))
        for (const g of guides) by = g.axis === 'x' ? [by[0] + found.delta[0], by[1]] : [by[0], by[1] + found.delta[1]]
      }
      const exact: [boolean, boolean] = [guides.some((g) => g.axis === 'x'), guides.some((g) => g.axis === 'y')]
      copying = m.altKey
      if (copying) made ??= copy(p, ids)
      const commands = copying ? [...made!.commands, ...moveCommands(p, quads, ids, by, exact, (x) => made!.ids[ids.indexOf(x)]!)] : moveCommands(p, quads, ids, by, exact)
      draft(commands, `${copying ? 'Copy' : 'Move'} ${names}`)
      show({ guides })
    },
    end() {
      show({ guides: [] })
      if (copying) select(made!.ids)
      void commit()
    },
    cancel: () => show({ guides: [] }),
    click() {
      if (e.shiftKey && was) select(before.filter((x) => x !== id))
      else if (!e.shiftKey && was && (before.length > 1 || top !== id)) select([top])
    },
  })
}

/** Shapes and pictures get another width and height; text, groups and drawn shapes another scale. */
function grow(e: React.PointerEvent, p: Project, q: Quad, n: number, show: Show) {
  const l = layerOf(p, q.id), from = handlePoint(q, n), k = shownZoom(), others = neighbours(p, get().quads, [q.id])
  const sized = l.type === 'image' || l.type === 'recording' || l.type === 'particles' || (l.type === 'shape' && l.shape !== 'path'), free = l.type === 'shape' || l.type === 'particles', upright = Math.abs(q.corners[0][1] - q.corners[1][1]) < 0.5 && Math.abs(q.corners[0][0] - q.corners[3][0]) < 0.5
  const paths = sized ? ['width', 'height'] : ['transform.scaleX', 'transform.scaleY']
  drag(e, {
    move(dx, dy, m) {
      let to: Pt = [from[0] + dx / k, from[1] + dy / k], guides: Guide[] = []
      if (upright && get().snap && !m.metaKey) {
        const found = snap({ corners: [to, to, to, to] }, others, [p.width, p.height], REACH / k)
        guides = found.guides.filter((g) => n < 4 || (g.axis === 'y') === (n % 2 === 0))
        for (const g of guides) to = g.axis === 'x' ? [g.at, to[1]] : [to[0], g.at]
      }
      // A stretched word or picture is rarely meant, so there ⇧ sets the shape free instead of keeping it.
      const r = resize(q, n, to, { keepShape: n < 4 && m.shiftKey === free, fromCentre: m.altKey })
      const size = (path: string, by: number) => clean(now(p, l, path) * by, sized ? 0.1 : 0.001)
      draft(put(p, l, {
        [paths[0]!]: size(paths[0]!, r.scaleX), [paths[1]!]: size(paths[1]!, r.scaleY),
        'transform.x': clean(q.at[0] + r.x, 0.01), 'transform.y': clean(q.at[1] + r.y, 0.01), ...(l.is3D && { 'transform.z': clean(now(p, l, 'transform.z') + r.z, 0.01) }),
      }), `Resize ${list([l])}`)
      show({ guides })
    },
    end: () => (show({ guides: [] }), void commit()),
    cancel: () => show({ guides: [] }),
  })
}
function turn(e: React.PointerEvent, p: Project, q: Quad, from: Pt) {
  const l = layerOf(p, q.id), start = now(p, l, 'transform.rotation'), k = shownZoom()
  let last = from, by = 0
  drag(e, {
    move(dx, dy, m) {
      const to: Pt = [from[0] + dx / k, from[1] + dy / k]
      by += turnBy(q, last, to)
      last = to
      draft(put(p, l, { 'transform.rotation': clean(start + by, m.shiftKey ? 15 : 0.1) }), `Turn ${list([l])}`)
    },
  })
}

/** What a click would choose while a setting waits for a layer. */
export function aimed(e: { clientX: number; clientY: number }, frame: Element): string | null {
  const { aim, quads, selection } = get(), p = project()
  return aim && p ? hit(quads.filter((q) => aim.ids.has(q.id)), framePoint(e, frame), p, openGroup(p, selection)) : null
}

/** Goes into a group, starts typing in a text, or shows the points of a drawing. */
export function enter(e: React.MouseEvent, frame: Element) {
  const s = get(), p = project(s), id = s.selection[0]
  if (!p || !id || s.selection.length > 1 || s.playing) return
  const l = layerOf(p, id), at = framePoint(e, frame)
  if (l.type === 'group') {
    const next = hit(s.quads, at, p, id)
    if (next && next !== id) select([next])
  } else if (hit(s.quads, at, p, openGroup(p, [id])) !== id) return
  else if (l.type === 'text') set({ editing: id })
  else if (l.type === 'shape' && l.shape === 'path') openPoints(id)
}
export function menuAt(e: React.MouseEvent, frame: Element) {
  const s = get(), p = project(s), id = p && !s.playing && !s.editing ? hit(s.quads, framePoint(e, frame), p, openGroup(p, s.selection)) : null
  if (!id) return
  e.preventDefault()
  if (!s.selection.includes(id)) select([id])
  set({ menu: { x: e.clientX, y: e.clientY } })
}
/** Out of the group you are in, or else out of the selection. */
export function leave() {
  const p = project(), up = p && openGroup(p, get().selection)
  select(up ? [up] : [])
}

/** The place in the text nearest to a point of the frame. Null when the point is not on the text. */
export function caretAt(at: Pt, anywhere = false): number | null {
  const { quads, carets, editing } = get(), q = quads.find((x) => x.id === editing), own = q && onPlane(ownPlace(q), at)
  if (!q || !own || !carets.length) return null
  const [x, y] = [own[0] - q.box[0], own[1] - q.box[1]], room = 0.3 * (carets[0]!.bottom - carets[0]!.top)
  if (!anywhere && (own[0] < q.box[0] - room || own[0] > q.box[2] + room || own[1] < q.box[1] - room || own[1] > q.box[3] + room)) return null
  const away = carets.map((c) => 1000 * Math.max(0, c.top - y, y - c.bottom) + Math.abs(c.x - x))
  return away.indexOf(Math.min(...away))
}
