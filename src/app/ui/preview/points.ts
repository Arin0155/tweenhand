import { mapped } from '../../../document/arrange.ts'
import type { Command } from '../../../document/commands.ts'
import { bounds, fitBox, maskMiddle, type Outline, switchKnot, toPath, withKnot, withoutKnot } from '../../../document/outline.ts'
import { allLayers, type Anim, type Layer, type Mask, type TextLayer } from '../../../document/schema.ts'
import { setAt } from '../../../document/keys.ts'
import { setPaths } from '../../../document/settings.ts'
import { isKeyed, valueAt } from '../../../engine/animate.ts'
import { project as through } from '../../../engine/matrix.ts'
import type { Pt, Quad } from '../../../engine/render.ts'
import { drag } from '../drag.ts'
import { list, ownTime } from '../setting.ts'
import { commit, get, project, set, type Shaping, shownZoom } from '../state.ts'
import { flat, onPlane, ownPlace } from './geometry.ts'

/** From the points of a shape or mask to the frame, and back. */
export type Place = { to(p: Pt): Pt; from(p: Pt): Pt | null }
export function placeOf(l: Layer, q: Quad, mask: Mask | null, outline: Outline): Place {
  const m = ownPlace(q), t = ownTime({ kind: 'layer', p: project()!, t: get().t }, l)
  // The contents of a group are measured from its anchor, everything else from the corner of its box.
  const [ox, oy] = l.type === 'group' ? [0, 0] : q.box, [cx, cy] = mask && outline.length ? maskMiddle(outline) : [0, 0], k = mask ? valueAt(mask.scale, t) || 1e-6 : 1, x = ox + cx + (mask ? valueAt(mask.x, t) : 0), y = oy + cy + (mask ? valueAt(mask.y, t) : 0)
  return {
    to: (p) => flat(m, x + (p[0] - cx) * k, y + (p[1] - cy) * k) ?? [0, 0],
    from: (p) => { const at = onPlane(m, p); return at && [(at[0] - x) / k + cx, (at[1] - y) / k + cy] },
  }
}
const now = (l: Layer) => ownTime({ kind: 'layer', p: project()!, t: get().t }, l)
/** What is being shaped now: its layer, its mask, and its path. Null when it is gone. */
export function shaped(s: Shaping) {
  const p = project(), l = p && allLayers(p).find((x) => x.id === s.layer), mask = l?.masks.find((m) => m.id === s.mask) ?? null
  const path = s.along ? (l?.type === 'text' ? l.along?.path : undefined) : s.mask ? mask?.path : l?.type === 'shape' && l.shape === 'path' ? l.path : undefined
  return l && path !== undefined ? { l, mask, path: valueAt(path, now(l)) } : null
}
export const openPoints = (layer: string, mask: string | null = null, along = false) => set({ selection: [layer], editing: null, picked: [], shaping: { layer, mask, along, path: null, outline: [], knot: null, held: null } })

const three = (v: number) => Number(v.toFixed(3))
/** Moves a layer by a distance in its own space, also where it is animated. */
function shift(l: Layer, q: Quad, dx: number, dy: number): [string, unknown][] {
  const [x, y, z] = through(q.turn, dx, dy), by = (key: 'x' | 'y' | 'z', d: number): [string, unknown] => [`transform.${key}`, mapped(l.transform[key], (v) => three(v + d))]
  return [by('x', x), by('y', y), ...(l.is3D ? [by('z', z)] : [])]
}
/** Puts a text on a line that was drawn around the layer's anchor, right where it was drawn. */
export function standOn(l: TextLayer, q: Quad, outline: Outline): Command[] {
  const fit = fitBox(outline), t = now(l)
  return [{ op: 'setLayer', layer: l.id, set: setPaths([['along', { path: toPath(fit.outline), offset: 0 }], ...shift(l, q, fit.x + valueAt(l.transform.anchorX, t) * fit.width, fit.y + valueAt(l.transform.anchorY, t) * fit.height)]) }]
}
/** Gives a shape, a mask or the path of a text other points. What does not change stays where it is on the frame. */
function reshape(l: Layer, q: Quad, mask: Mask | null, from: Outline, to: Outline): { commands: Command[]; path: string; outline: Outline } {
  if (mask) {
    // A mask is scaled around its middle, which may be somewhere else now.
    const [a, b] = [maskMiddle(from), maskMiddle(to)], k = 1 - valueAt(mask.scale, now(l)), path = toPath(to)
    return { path, outline: to, commands: [{ op: 'setLayer', layer: l.id, set: setPaths([[`masks.${mask.id}.path`, setAt(mask.path, now(l), path, project()!.fps)], ...(k ? [[`masks.${mask.id}.x`, mapped(mask.x, (v) => v + k * (a[0] - b[0]))], [`masks.${mask.id}.y`, mapped(mask.y, (v) => v + k * (a[1] - b[1]))]] as [string, unknown][] : [])]) }] }
  }
  const text = l.type === 'text', at = text ? 'along.path' : 'path', raw = (text ? l.along!.path : l.type === 'shape' ? l.path : '') as Anim<string>, { fps } = project()!
  const w = q.box[2] - q.box[0], h = q.box[3] - q.box[1], ax = w ? -q.box[0] / w : 0.5, ay = h ? -q.box[1] / h : 0.5, moved = (x: number, y: number, w: number, h: number) => shift(l, q, x + ax * w + q.box[0], y + ay * h + q.box[1])
  if (isKeyed(raw)) {
    // The other keyframes have to stay as they are, so the box stays too. That of a text follows the first keyframe.
    const path = toPath(to), next = setAt(raw, now(l), path, fps) as { keys: { v: string }[] }, [, , r, b] = bounds(to)
    return { path, outline: to, commands: [{ op: 'setLayer', layer: l.id, set: setPaths([[at, next], ...(text && next.keys[0]!.v === path ? moved(0, 0, r, b) : [])]) }] }
  }
  // The box begins at 0, 0 again, and the anchor keeps its place in the box, so the layer moves along.
  const fit = fitBox(to), path = toPath(fit.outline)
  return { path, outline: fit.outline, commands: [{ op: 'setLayer', layer: l.id, set: setPaths([[at, path], ...(text ? [] : [['width', fit.width], ['height', fit.height]] as [string, unknown][]), ...moved(fit.x, fit.y, fit.width, fit.height)]) }] }
}

type Knots = [part: number, index: number]
/** Everything that has to stay the same while the points change. */
function hold() {
  const s = get().shaping, now = s && shaped(s), q = now && get().quads.find((x) => x.id === now.l.id)
  if (!s || !now || !q || now.l.locked || now.path !== s.path) return null
  const base = s.outline, place = placeOf(now.l, q, now.mask, base)
  return {
    base, place,
    show(next: Outline, knot: Knots | null = s.knot) {
      const { commands, path, outline } = reshape(now.l, q, now.mask, base, next)
      set({ draft: { commands, label: `${now.mask ? 'Mask' : s.along ? 'Path' : 'Shape'} of ${list([now.l])}` }, shaping: { ...s, path, outline, knot, held: { outline: next, place: place.to } } })
    },
    /** Saves it. The points follow the layer again as soon as its new place has been drawn. */
    async keep() {
      await commit()
      setTimeout(() => get().shaping?.held && !get().draft && set({ shaping: { ...get().shaping!, held: null } }), 120)
    },
    back: () => set({ shaping: s }),
  }
}

export function pressKnot(e: React.PointerEvent, knot: Knots) {
  const h = hold()
  if (e.button !== 0) return
  e.stopPropagation()
  set({ shaping: { ...get().shaping!, knot } })
  if (!h) return
  const at = h.base[knot[0]]!.knots[knot[1]]!, from = h.place.to([at.x, at.y]), k = shownZoom()
  drag(e, {
    move(dx, dy, m) {
      const [x, y] = !m.shiftKey ? [dx, dy] : Math.abs(dx) > Math.abs(dy) ? [dx, 0] : [0, dy], to = h.place.from([from[0] + x / k, from[1] + y / k])
      if (to) h.show(withKnot(h.base, knot, (n) => ({ ...n, x: to[0], y: to[1] })), knot)
    },
    end: () => void h.keep(), cancel: h.back,
    click: () => e.altKey && (h.show(switchKnot(h.base, knot), knot), void h.keep()),
  })
}
export function pressHandle(e: React.PointerEvent, knot: Knots, side: 'in' | 'out') {
  const h = hold(), other = side === 'in' ? 'out' : 'in'
  if (e.button !== 0) return
  e.stopPropagation()
  if (!h) return
  const at = h.base[knot[0]]!.knots[knot[1]]!, from = h.place.to([at.x + at[side][0], at.y + at[side][1]]), k = shownZoom(), long = Math.hypot(...at[other]), near = Math.hypot(...at[side])
  // When both handles are on one line they stay on one, unless ⌥ is held.
  const smooth = long > 0 && near > 0 && (at.in[0] * at.out[0] + at.in[1] * at.out[1]) / (long * near) < -0.999
  drag(e, {
    move(dx, dy, m) {
      const to = h.place.from([from[0] + dx / k, from[1] + dy / k])
      if (!to) return
      const own: Pt = [to[0] - at.x, to[1] - at.y], size = Math.hypot(...own) || 1
      h.show(withKnot(h.base, knot, (n) => ({ ...n, [side]: own, ...(smooth && !m.altKey && { [other]: [(-own[0] / size) * long, (-own[1] / size) * long] }) })))
    },
    end: () => void h.keep(), cancel: h.back,
  })
}
/** Takes the chosen point away. */
export function removeKnot() {
  const h = hold(), knot = get().shaping?.knot
  if (!h || !knot) return
  const next = withoutKnot(h.base, knot)
  if (next === h.base) return set({ message: 'A closed line needs three points, and an open one two. Press Escape first to delete the whole layer.' })
  h.show(next, null)
  return h.keep()
}
