import { freshId, idsOf, into } from '../../../document/arrange.ts'
import { applyCommands, type Command } from '../../../document/commands.ts'
import { box, corner, fitBox, type Knot, mapOutline, type Outline, oval, toPath } from '../../../document/outline.ts'
import { allLayers, type Layer, type Project, type Scene, sceneStart } from '../../../document/schema.ts'
import { parseColor, valueAt } from '../../../engine/animate.ts'
import { type Pt, sceneAt } from '../../../engine/render.ts'
import { drag } from '../drag.ts'
import { list } from '../setting.ts'
import { commit, draft, get, project, select, set, shownZoom, stop, type Tool } from '../state.ts'
import { currentScene } from '../timeline/edit.ts'
import { groupsOf, type Guide, onPlane, ownPlace, pickable, snap } from './geometry.ts'
import { framePoint, type Live, openGroup } from './move.ts'
import { openPoints, placeOf, standOn } from './points.ts'

const REACH = 6
/** The tool that the pointer uses now. */
export const toolNow = (s = get()): Tool => (s.space ? 'hand' : s.tool)

/** Takes another tool. A line that the pen was drawing is finished first. */
export function useTool(tool: Tool) {
  finishPen(false)
  set({ tool, ...(tool === 'rect' || tool === 'ellipse' || tool === 'pen' ? {} : { masking: false }) })
}
/** Drawing makes a mask of the selected layer, or layers again. */
export function toggleMask() {
  const s = get()
  if (!s.masking && s.selection.length !== 1) return set({ message: 'Select the layer that should get a mask first.' })
  set({ masking: s.masking === 'mask' ? false : 'mask', tool: s.masking === 'mask' ? 'select' : s.tool === 'ellipse' || s.tool === 'pen' ? s.tool : 'rect', editing: null, shaping: null })
}

/** What the pen draws next is the path that the selected text stands on. */
export const drawPath = () => set({ masking: 'path', tool: 'pen', editing: null, shaping: null, pen: null })

/** A colour that can be seen on the background: one of the brand if there is one, or else white or black. */
function ink(p: Project, scene: Scene): string {
  const light = (c: string) => { const [r, g, b] = parseColor(c) as unknown as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b }
  const back = scene.background ?? sceneAt(p, get().t)?.scene.background, behind = back ? light(valueAt(back.kind === 'solid' ? back.color : back.stops[0]!.color, 0)) : 0
  return [...p.brand.colors, '#ffffff', '#111111'].find((c) => Math.abs(light(c) - behind) > 0.35) ?? '#ffffff'
}
/** Puts a layer in front of the selected one and in its group. Its x and y are places on the frame. */
export function adding(p: Project, scene: Scene, layer: { id: string } & Record<string, unknown>): Command[] {
  const s = get(), last = scene.layers.findLast((l) => s.selection.includes(l.id)), add: Command = { op: 'addLayer', scene: scene.id, layer }
  if (!last) return [add]
  return [add, ...into(applyCommands(p, [add]), [layer.id], groupsOf(p, last.id).at(-1) ?? null, scene.layers[scene.layers.indexOf(last) + 1]?.id ?? null, s.t - sceneStart(p, scene.id))]
}
type Masker = { l: Layer; id: string | null; label: string; make(o: Outline): Command[] }
/** The layer that gets the mask or the path, and a way to give it one. */
function masker(p: Project): Masker | null {
  const s = get(), l = allLayers(p).find((x) => x.id === s.selection[0]), q = s.quads.find((x) => x.id === l?.id)
  if (!l || !q || l.locked) return set({ message: l?.locked ? 'This layer is locked.' : `The layer that should get a ${s.masking} cannot be seen at this moment.` }), null
  if (s.masking === 'path') return l.type !== 'text' ? (set({ message: 'Only a text can follow a path. Select one first.' }), null) : { l, id: null, label: `Path of ${list([l])}`, make: (o) => standOn(l, q, mapOutline(o, (at) => onPlane(ownPlace(q), at) ?? at)) }
  const id = freshId(new Set(l.masks.map((m) => m.id)), 'mask'), place = placeOf(l, q, null, [])
  return { l, id, label: `Mask ${list([l])}`, make: (o) => [{ op: 'setLayer', layer: l.id, set: { masks: { [id]: { id, path: toPath(mapOutline(o, (at) => place.from(at) ?? at)) } } } }] }
}
/** Saves what was drawn, and goes back to selecting. */
async function done(id: string, mask: Masker | null, points: boolean) {
  set({ tool: 'select', masking: false, pen: null })
  if (mask) openPoints(mask.l.id, mask.id, mask.id === null)
  else if (points) openPoints(id)
  else select([id])
  await commit()
}

/** A press on the preview with any tool but the first one. */
export function pressTool(e: React.PointerEvent, frame: Element, show: (x: Partial<Live>) => void) {
  const s = get(), p = project(s), tool = toolNow(s), scene = currentScene(s), at = framePoint(e, frame)
  if (e.button !== 0 || !p) return
  show({ hover: null })
  if (tool === 'hand') return drag(e, { cursor: 'grabbing', end() {}, move: (dx, dy) => set({ pan: [s.pan[0] + dx, s.pan[1] + dy] }), cancel: () => set({ pan: s.pan }) })
  if (s.playing) return void stop()
  if (!scene) return set({ message: 'Add a scene first, with the plus next to “Scenes”.' })
  if (tool === 'text') return drag(e, { move() {}, end: () => addText(p, scene, at), click: () => addText(p, scene, at) })
  if (tool === 'pen') return pressPen(e, at)
  if (tool === 'rect' || tool === 'ellipse') return drawBox(e, p, scene, tool, at, show)
}
function addText(p: Project, scene: Scene, [x, y]: Pt) {
  const id = freshId(idsOf(p), 'text')
  draft(adding(p, scene, { type: 'text', id, name: 'Text', text: 'Text', font: Object.keys(p.fonts)[0] ?? 'System', size: Math.round(p.height / 9), fill: { kind: 'solid', color: ink(p, scene) }, transform: { x: Math.round(x), y: Math.round(y) } }), 'Add a text')
  // Typing can start only when the layer is really there.
  void done(id, null, false).then(() => set({ editing: id }))
}
function drawBox(e: React.PointerEvent, p: Project, scene: Scene, shape: 'rect' | 'ellipse', at: Pt, show: (x: Partial<Live>) => void) {
  const s = get(), mask = s.masking ? masker(p) : null, id = freshId(idsOf(p), shape), k = shownZoom(), others = pickable(s.quads, p, openGroup(p, s.selection)).map((x) => x.quad), color = ink(p, scene), name = shape === 'rect' ? 'Rectangle' : 'Ellipse'
  if (s.masking && !mask) return
  const make = (a: Pt, b: Pt) => {
    const [l, t, r, d] = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])].map(Math.round) as [number, number, number, number]
    draft(mask ? mask.make((shape === 'rect' ? box : oval)(l, t, r, d)) : adding(p, scene, { type: 'shape', id, name, shape, width: r - l, height: d - t, fill: { kind: 'solid', color }, transform: { x: (l + r) / 2, y: (t + d) / 2 } }), mask ? mask.label : `Draw ${shape === 'rect' ? 'a rectangle' : 'an ellipse'}`)
  }
  drag(e, {
    cursor: 'crosshair',
    move(dx, dy, m) {
      let to: Pt = [at[0] + dx / k, at[1] + dy / k], guides: Guide[] = []
      if (get().snap && !m.metaKey) {
        const found = snap({ corners: [to, to, to, to] }, others, [p.width, p.height], REACH / k)
        guides = found.guides
        for (const g of guides) to = g.axis === 'x' ? [g.at, to[1]] : [to[0], g.at]
      }
      let [w, h] = [to[0] - at[0], to[1] - at[1]]
      if (m.shiftKey) {
        const side = Math.max(Math.abs(w), Math.abs(h))
        ;[w, h] = [w < 0 ? -side : side, h < 0 ? -side : side]
      }
      make(m.altKey ? [at[0] - w, at[1] - h] : at, [at[0] + w, at[1] + h])
      show({ guides })
    },
    end: () => (show({ guides: [] }), void done(id, mask, false)),
    click() {
      const half = Math.round(p.height / 10)
      make([at[0] - half, at[1] - half], [at[0] + half, at[1] + half])
      void done(id, mask, false)
    },
    cancel: () => show({ guides: [] }),
  })
}

// ---------- the pen
function pressPen(e: React.PointerEvent, [x, y]: Pt) {
  const s = get(), knots = s.pen?.knots ?? [], k = shownZoom(), near = (n: Knot | undefined, reach: number) => n !== undefined && Math.hypot(n.x - x, n.y - y) * k < reach
  if (s.masking && !knots.length && !masker(project(s)!)) return
  const closing = knots.length > 1 && near(knots[0], 9)
  // A second click on the last point ends the line, as a double-click does.
  if (!closing && near(knots.at(-1), 4)) return finishPen(false)
  const at = corner(Math.round(x), Math.round(y)), end = () => closing && finishPen(true)
  if (!closing) set({ pen: { knots: [...knots, at], to: null } })
  drag(e, {
    cursor: 'crosshair', end, click: end, cancel: () => set({ pen: s.pen }),
    move(dx, dy) {
      const out: Pt = [Math.round(dx / k), Math.round(dy / k)], back: Pt = [-out[0], -out[1]]
      set({ pen: { knots: closing ? [{ ...knots[0]!, in: back }, ...knots.slice(1)] : [...knots, { ...at, in: back, out }], to: null } })
    },
  })
}
/** Makes a layer or a mask of the line. */
export function finishPen(closed: boolean) {
  const s = get(), p = project(s), scene = currentScene(s), knots = s.pen?.knots ?? []
  if (!s.pen) return
  if (!p || !scene || knots.length < 2) return set({ pen: null })
  const mask = s.masking ? masker(p) : null, outline: Outline = [{ knots, closed: closed || s.masking === 'mask' }], id = freshId(idsOf(p), 'drawing')
  if (s.masking && !mask) return
  if (mask) draft(mask.make(outline), mask.label)
  else {
    const fit = fitBox(outline), paint = ink(p, scene)
    draft(adding(p, scene, {
      type: 'shape', id, name: closed ? 'Drawing' : 'Line', shape: 'path', path: toPath(fit.outline), width: fit.width, height: fit.height, transform: { x: fit.x + fit.width / 2, y: fit.y + fit.height / 2 },
      ...(closed ? { fill: { kind: 'solid', color: paint } } : { fill: null, stroke: { width: Math.max(2, Math.round(p.height / 135)), color: paint } }),
    }), `Draw ${closed ? 'a shape' : 'a line'}`)
  }
  void done(id, mask, true)
}
/** Takes the last point of the line back. */
export function stepPen() {
  const { pen } = get()
  if (pen) set({ pen: pen.knots.length > 1 ? { ...pen, knots: pen.knots.slice(0, -1) } : null })
}
