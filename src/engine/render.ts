import type { Canvas, Image, Surface } from 'canvaskit-wasm'
import { type Anim, lentLayers, type Layer, type Project, type Scene, type Transform } from '../document/schema.ts'
import type { LayerState } from '../catalog/types.ts'
import { isKeyed, valueAt } from './animate.ts'
import { average } from './average.ts'
import { cameraMatrix, depth, focusBlur, in3D } from './camera.ts'
import { behind, composeLayer } from './compose.ts'
import { drawLayerContent, fillPaint, type Kept, layerSize, type Moment } from './layers.ts'
import { inverse, type Mat, multiply, project, rotate, scale, translate } from './matrix.ts'
import { groupOf, active, boxOf, busy, chain, EPS, evaluateCamera, isOn, motionOf, offset, ownTime, placeOf, turnOf } from './motion.ts'
import { type Engine, rgbaInfo, withScope, type Scope } from './skia.ts'
import { inOrder } from './order.ts'
import { trimLayouts } from './text.ts'
import { between, carriedOver, placed, placeMatrix, sceneAt, scenesAt, shapeBetween, squareMatrix, transitionOf } from './transition.ts'

export { active, chain, groupOf, sceneAt, scenesAt }
export type FrameOptions = { scale?: number; blurSamples?: number; /** Without the backgrounds of scenes, and see-through where no layer is. */ clear?: boolean }
const bare = new WeakMap<Project, Project>()
/** The same project without backgrounds; the same one each time, because much is kept by scene. */
function withoutBackgrounds(p: Project): Project {
  let q = bare.get(p)
  if (!q) bare.set(p, (q = { ...p, scenes: p.scenes.map((s) => ({ ...s, background: null })) }))
  return q
}

export const frameSize = (p: Project, k = 1): [number, number] => [Math.max(1, Math.round(p.width * k)), Math.max(1, Math.round(p.height * k))]

/** A layer's own transform, without any moves. */
export function localMatrix(tr: Transform, t: number): Mat {
  const v = (k: keyof Transform) => valueAt(tr[k], t)
  return multiply(translate(v('x'), v('y'), v('z')), rotate('z', v('rotation')), rotate('y', v('rotateY')), rotate('x', v('rotateX')), scale(v('scaleX'), v('scaleY')))
}


/** Where a layer's anchor sits, before its own box is taken into account. */
function origin(m: Moment, l: Layer): Mat {
  const all = chain(m.scene, l), place = multiply(...all.map((x) => placeOf(m, x)))
  return in3D(all) ? multiply(cameraMatrix(m.p, evaluateCamera(m)), place) : place
}
const world = (m: Moment, l: Layer): Mat => multiply(origin(m, l), offset(m, l))

/** A layer's box as it lands on the flat frame: left, top, right, bottom from the frame centre. Null when it is behind the camera. */
export function layerBox(e: Engine, dir: string, p: Project, scene: Scene, l: Layer, t: number): [number, number, number, number] | null {
  const m = { e, dir, p, scene, t } as Moment, place = world(m, l), [w, h] = layerSize(m, l, ownTime(m, l))
  const points = [[0, 0], [w, 0], [w, h], [0, h]].map(([x, y]) => project(place, x!, y!))
  if (points.some((q) => q[3] < 0.01)) return null
  const xs = points.map((q) => q[0] / q[3]), ys = points.map((q) => q[1] / q[3])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

/** Neighbouring 3D layers are drawn far to near; 2D layers keep their place in the list. */
function sortDepth(m: Moment, layers: Layer[]): Layer[] {
  const out: Layer[] = []
  let run: Parameters<typeof inOrder<Layer>>[0] = []
  const flush = () => (out.push(...inOrder(run)), (run = []))
  for (const l of layers) {
    if (in3D(chain(m.scene, l))) {
      const [x0, y0, x1, y1] = boxOf(m, l)
      run.push({ item: l, place: multiply(origin(m, l), translate(x0, y0)), size: [x1 - x0, y1 - y0] })
    } else flush(), out.push(l)
  }
  flush()
  return out
}

function drawChildren(m: Moment, c: Canvas, group: Layer | null) {
  const mattes = lentLayers(m.scene.layers)
  const mine = m.scene.layers.filter((l) => !mattes.has(l.id) && !m.without?.has(l.id) && groupOf(m.scene, l) === group && (group || !m.part || l.behind === (m.part === 'behind')) && !l.hidden && isOn(m.scene, l, m.frameT))
  for (const l of sortDepth(m, mine)) drawLayer(m, c, l)
}

/** The blur from a layer's moves, and from the camera being focused elsewhere. A layer has one distance, that of its middle. */
function blurOf(m: Moment, l: Layer): number {
  const { blur } = motionOf(m, l), cam = evaluateCamera(m)
  // The layers of a group are out of focus each by itself.
  if (!(cam.aperture > 0) || l.type === 'group' || l.type === 'adjustment' || !in3D(chain(m.scene, l))) return blur
  const [x0, y0, x1, y1] = boxOf(m, l)
  return Math.hypot(blur, focusBlur(m.p, cam, project(origin(m, l), (x0 + x1) / 2, (y0 + y1) / 2)[3]))
}

function drawLayer(moment: Moment, c: Canvas, l: Layer) {
  const m = l.motionBlur || moment.t === moment.frameT ? moment : { ...moment, t: moment.frameT }
  if (!isOn(m.scene, l, m.frameT)) return
  const own = ownTime(m, l), moved = motionOf(m, l), opacity = Math.min(1, Math.max(0, valueAt(l.transform.opacity, own) * moved.opacity))
  if (opacity === 0) return
  const all = chain(m.scene, l)
  if (l.type !== 'group' && in3D(all) && depth(origin(m, l)) < 0.01) return
  const place = world(m, l), cut = moved.clip.some((v, i) => v !== (i < 2 ? 0 : 1)) ? shownPart(m, l, moved.clip) : null
  composeLayer(m, c, l, opacity, blurOf(m, l), {
    world: place, own,
    drawSelf(m, c) {
      c.save()
      if (l.type !== 'group') {
        c.concat(place)
        if (cut) c.clipRect(cut, m.ck.ClipOp.Intersect, true)
        // What an adjustment paints is where it works: everywhere, unless a move or a mask says otherwise.
        if (l.type === 'adjustment') c.drawColor(m.ck.WHITE)
        else drawLayerContent(m, c, l, own, [moved.trimStart, moved.trimEnd])
      } else if (!cut) drawChildren(m, c, l)
      else {
        // The layers of a group find their own places, so only the cut is made in the group's space.
        const back = inverse(place)
        if (back) {
          c.concat(place)
          c.clipRect(cut, m.ck.ClipOp.Intersect, true)
          c.concat(back)
          drawChildren(m, c, l)
        }
      }
      c.restore()
    },
    drawMatte: (m, c) => drawLayer(m, c, m.scene.layers.find((x) => x.id === l.matte!.layer)!),
  })
}

/** The part of a layer that a move leaves to be seen, in the layer's own space. An edge that has not moved lets everything beyond it through. */
function shownPart(m: Moment, l: Layer, clip: LayerState['clip']): Float32Array {
  // A group is drawn from its anchor, everything else from the corner of its box.
  const all = boxOf(m, l), [x0, y0, x1, y1] = l.type === 'group' ? all : [0, 0, all[2] - all[0], all[3] - all[1]], [a, b, c, d] = clip, FAR = 1e5
  if (c <= a || d <= b) return m.ck.LTRBRect(0, 0, 0, 0)
  return m.ck.LTRBRect(a > 0 ? x0 + (x1 - x0) * a : -FAR, b > 0 ? y0 + (y1 - y0) * b : -FAR, c < 1 ? x0 + (x1 - x0) * c : FAR, d < 1 ? y0 + (y1 - y0) * d : FAR)
}

/** True when no animated value inside `v` changes between two times. */
function isSteady(v: unknown, from: number, to: number): boolean {
  if (typeof v !== 'object' || v === null) return true
  if (isKeyed(v as Anim<number>)) {
    const [x, y, z] = [from, (from + to) / 2, to].map((t) => valueAt(v as Anim<number>, t))
    return x === y && y === z
  }
  return Object.values(v).every((x) => isSteady(x, from, to))
}

/** True when the camera stands still between two times, its moves included. */
function steadyCamera(m: Moment, from: number, to: number): boolean {
  const [a, b, c] = [from, (from + to) / 2, to].map((t) => JSON.stringify(evaluateCamera(m, t)))
  return a === b && b === c
}

/** True when nothing about a layer changes between two moments of a scene. */
function isStill(m: Moment, l: Layer, from: number, to: number): boolean {
  if (!l.motionBlur) return true
  const { scene } = m, steady = (v: unknown, start: number) => isSteady(v, from - start, to - start)
  const own = (x: Layer) => x.type !== 'particles' && isSteady(x, ownTime(m, x, from), ownTime(m, x, to)) && busy(m, x).every(([a, b]) => to < a || from > b) &&
    (x.type !== 'text' || x.moves.every((mv) => to - x.start < mv.at || from - x.start > mv.at + mv.duration))
  const all = chain(scene, l)
  return (
    all.every(own) &&
    (!in3D(all) || steadyCamera(m, from, to)) &&
    (l.type !== 'group' || scene.layers.every((x) => x === l || !chain(scene, x).includes(l) || ((x.type === 'group' || own(x)) && isStill(m, x, from, to)))) &&
    (!l.matte || isStill(m, scene.layers.find((x) => x.id === l.matte!.layer)!, from, to))
  )
}

const SHUTTER = 0.5 // of a frame: the classic 180 degree film look

/** The same moment, with everything moved on the frame. Null when it is squeezed to nothing. */
function moved(m: Moment, view: Mat): Moment | null {
  const back = inverse(view)
  return back && { ...m, base: multiply(m.base, view), unbase: multiply(back, m.unbase), k: m.k * Math.sqrt(Math.abs(view[0]! * view[5]! - view[1]! * view[4]!)) }
}
/** A whole scene. `view` moves everything in it but the background. */
function drawMoment(m: Moment, view?: Mat) {
  const c = m.surface.getCanvas()
  c.save()
  c.scale(m.k, m.h / m.p.height)
  if (m.scene.background) c.drawRect(m.ck.XYWHRect(0, 0, m.p.width, m.p.height), fillPaint(m, m.scene.background, m.t, m.p.width, m.p.height))
  c.restore()
  const seen = view ? moved(m, view) : m
  if (!seen) return
  c.save()
  c.concat(seen.base)
  drawChildren(seen, c, null)
  c.restore()
}

/** Where the box of a layer lands on the frame, and how much its groups let through. Null when it is behind the camera or has no size. */
function landed(m: Moment, l: Layer) {
  const place = origin(m, l), [x0, y0, x1, y1] = boxOf(m, l), at = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => project(place, x!, y!))
  if (x1 - x0 < 0.01 || y1 - y0 < 0.01 || at.some((q) => q[3] < 0.01)) return null
  return placed(at.map((q): [number, number] => [q[0] / q[3], q[1] / q[3]]))
}
const seenBy = (m: Moment, l: Layer) => Math.min(1, Math.max(0, valueAt(l.transform.opacity, ownTime(m, l)) * motionOf(m, l).opacity))
const throughGroups = (m: Moment, l: Layer) => chain(m.scene, l).slice(0, -1).filter((x) => x.type === 'group').reduce((o, x) => o * seenBy(m, x), 1)

/** One layer on its way to become another. Shapes of one kind change setting by setting; all others dissolve inside one place. */
function drawCarried(ma: Moment, from: Layer, mb: Moment, to: Layer, q: number, c: Canvas) {
  const A = landed(ma, from), B = landed(mb, to), on = A && B && between(A, B, q), { ck } = ma, over = [throughGroups(ma, from), throughGroups(mb, to)] as const
  const shape = on && shapeBetween(ma, from, A, mb, to, B, on, q)
  if (shape) {
    const place = placeMatrix(on), blend = (a: number, b: number) => a + (b - a) * q
    c.save()
    c.concat(ma.base)
    composeLayer(ma, c, shape, blend(seenBy(ma, from) * over[0], seenBy(mb, to) * over[1]), blend(blurOf(ma, from), blurOf(mb, to)), {
      world: place, own: 0, drawMatte() {},
      drawSelf(m, c) {
        c.save()
        c.concat(place)
        drawLayerContent(m, c, shape, 0)
        c.restore()
      },
    })
    return c.restore()
  }
  c.saveLayer()
  for (const [m, l, own, share, groups] of [[ma, from, A, 1 - q, over[0]], [mb, to, B, q, over[1]]] as const) {
    const back = on && inverse(squareMatrix(own!)), seen = back ? moved(m, multiply(squareMatrix(on), back)) : m
    if (!seen) continue
    // The two shares add up, so what is the same in both does not fade in between.
    const paint = m.s.use(new ck.Paint())
    paint.setAlphaf(share * groups)
    paint.setBlendMode(ck.BlendMode.Plus)
    c.saveLayer(paint)
    c.concat(seen.base)
    drawLayer(seen, c, l)
    c.restore()
  }
  c.restore()
}

/** Paints a finished frame, motion blur included, on a surface of exactly frameSize(p, o.scale). */
export function drawFrame(e: Engine, target: Surface, dir: string, whole: Project, t: number, o: FrameOptions = {}): void {
  const p = o.clear ? withoutBackgrounds(whole) : whole, { ck } = e, empty = o.clear ? ck.TRANSPARENT : ck.BLACK, [w, h] = frameSize(p, o.scale), k = w / p.width, now = scenesAt(p, t)
  trimLayouts(e)
  if (!now) return target.getCanvas().clear(empty)
  withScope((scope) => {
    const base = multiply(scale(k, h / p.height), translate(p.width / 2, p.height / 2))
    const unbase = multiply(translate(-p.width / 2, -p.height / 2), scale(1 / k, p.height / h))
    const samples = Math.max(1, Math.round(o.blurSamples ?? 1)), open = SHUTTER / p.fps, common = { e, ck, dir, p, w, h, k, base, unbase }
    // While the shutter is open a scene stays within itself, unless a transition leads on to the next.
    const cut = [-open / 2, 0, open / 2].some((d) => scenesAt(p, t + (samples > 1 ? d : 0))?.next), last = now.scene.duration - EPS
    const within = (x: number, end: number) => Math.min(Math.max(0, end), Math.max(0, x)), scenes = (off: number) => (cut ? scenesAt(p, t + off)! : { scene: now.scene, t: within(now.t + off, last) })

    /** What stays the same in a scene while the shutter is open: single layers, or its whole picture. */
    const kept = new Map<string, { cache: Moment['cache']; still: boolean; image?: Image }>()
    const keep = (scene: Scene, frameT: number) => {
      let k = kept.get(scene.id)
      if (!k) {
        const end = scene === p.overlay ? scene.duration - EPS : last, [from, to] = [-open / 2, open / 2].map((d) => (cut && scene !== p.overlay ? frameT + d : within(frameT + d, end))) as [number, number]
        const m = { e, dir, p, scene, t: frameT } as Moment, still = (l: Layer) => isStill(m, l, from, to)
        const all = samples > 1 && isSteady(scene.background, from, to) && scene.layers.every((l) => !isOn(scene, l, frameT) || still(l))
        kept.set(scene.id, (k = { cache: samples > 1 ? { scope, images: new Map(), still } : null, still: all }))
      }
      return k
    }
    const across = p.overlay, acrossT = within(t, across.duration - EPS), has = (part: 'behind' | 'front') => across.layers.some((l) => !l.hidden && l.behind === (part === 'behind'))
    const parts = { behind: has('behind'), front: across.layers.length > 0 && has('front') }

    const draw = (onto: Surface, off: number) => withScope((s) => {
      const c = onto.getCanvas(), at = scenes(off)
      const moment = (scene: Scene, t: number, frameT: number): Moment => ({ ...common, s, surface: onto, scene, t, frameT, cache: keep(scene, frameT).cache })
      const over = (part: 'behind' | 'front') => parts[part] && drawMoment({ ...moment(across, within(t + off, across.duration - EPS), acrossT), part })
      c.clear(empty)
      over('behind')
      if ('next' in at && at.next) drawTransition(c, s, moment(at.scene, at.t, at.t - off), moment(at.next.scene, at.next.t, at.next.t - off), at.next.progress)
      else drawMoment(moment(at.scene, at.t, cut ? at.t - off : now.t))
      over('front')
    })
    /** Both scenes, each as a picture of its own, and the transition between them. */
    const drawTransition = (c: Canvas, s: Scope, a: Moment, b: Moment, progress: number) => {
      const { move, params } = transitionOf(a.scene)!, pairs = carriedOver(a.scene, b.scene)
      // A scene that can be seen through still has to know what lies under it.
      const under = a.scene.background && b.scene.background ? undefined : behind(a, s)
      const shot = (m: Moment, without: string[], way: 'out' | 'in') => {
        const view = move.view?.(way, progress, params), mine = keep(m.scene, m.frameT), whole = mine.still && !view && !under
        if (whole && mine.image) return mine.image
        const image = (whole ? scope : s).use(e.withSurface(w, h, (surface) => (drawMoment({ ...m, surface, under, without: new Set(without), cache: view ? null : m.cache }, view), surface.makeImageSnapshot())))
        if (whole) mine.image = image
        return image
      }
      const from = shot(a, pairs.map((x) => x.from.id), 'out'), to = shot(b, pairs.map((x) => x.to.id), 'in')
      c.saveLayer()
      move.draw({ e, s, c, clip: ck.LTRBRect(0, 0, w, h), w, h, k, time: t, seed: p.seed, from, to, progress }, params)
      c.restore()
      for (const x of pairs) drawCarried({ ...a, cache: null }, x.from, { ...b, cache: null }, x.to, progress, c)
    }
    if (samples === 1 || (!cut && keep(now.scene, now.t).still && keep(across, acrossT).still)) return draw(target, 0)
    average(e, target, w, h, samples, (onto, n) => draw(onto, ((n + 0.5) / samples - 0.5) * open))
  })
}

export function renderFrame(e: Engine, dir: string, p: Project, t: number, o: FrameOptions = {}): Uint8Array {
  const [w, h] = frameSize(p, o.scale)
  return e.withSurface(w, h, (surface, c) => {
    drawFrame(e, surface, dir, p, t, o)
    surface.flush()
    return Uint8Array.from(c.readPixels(0, 0, rgbaInfo(e.ck, w, h)) as Uint8Array)
  })
}

export type Pt = [number, number]
export type Quad = {
  id: string
  /** Top left, top right, bottom right, bottom left, and the anchor, from the frame's centre. */
  corners: [Pt, Pt, Pt, Pt]
  anchor: Pt
  /** Turns the layer's own x, y into a place on the frame. */
  parent: Mat
  /** That x, y. */
  at: Pt
  /** Its rotation, tilt and scale. */
  turn: Mat
  /** Left, top, right, bottom in the layer's own space, measured from its anchor. */
  box: [number, number, number, number]
}
/** Every layer on screen at t, from back to front, also those across all scenes. A group comes before its contents, and its corners surround them. */
export function layerQuads(e: Engine, dir: string, p: Project, t: number): Quad[] {
  const at = sceneAt(p, t)
  if (!at) return []
  const across = { scene: p.overlay, t: Math.max(0, Math.min(t, p.overlay.duration - EPS)) }
  return [...(at.scene.background ? [] : quadsOf(e, dir, p, across, (l) => l.behind)), ...quadsOf(e, dir, p, at), ...quadsOf(e, dir, p, across, (l) => !l.behind)]
}
function quadsOf(e: Engine, dir: string, p: Project, at: { scene: Scene; t: number }, part: (l: Layer) => boolean = () => true): Quad[] {
  const { scene } = at, out: Quad[] = [], m = { e, dir, p, scene, t: at.t } as Moment
  const flat = (place: Mat, x: number, y: number): Pt | null => {
    const [px, py, , w] = project(place, x, y)
    return w < 0.01 ? null : [px / w, py / w]
  }
  const visit = (group: Layer | null) => {
    for (const l of sortDepth(m, scene.layers.filter((x) => groupOf(scene, x) === group && (group || part(x)) && !x.hidden && isOn(scene, x, at.t)))) {
      const all = chain(scene, l), own = ownTime(m, l), moved = motionOf(m, l), place = origin(m, l)
      // What a move adds counts as a part of the way there, so that dragging the layer changes only its own x and y.
      const above = multiply(...all.slice(0, -1).map((x) => placeOf(m, x)), translate(moved.x, moved.y, valueAt(l.transform.z, own)))
      const box = boxOf(m, l)
      const [x0, y0, x1, y1] = box
      const corners = [flat(place, x0, y0), flat(place, x1, y0), flat(place, x1, y1), flat(place, x0, y1)], anchor = flat(place, 0, 0)
      if (anchor && !corners.includes(null)) out.push({ id: l.id, corners: corners as Quad['corners'], anchor, at: [valueAt(l.transform.x, own), valueAt(l.transform.y, own)], turn: turnOf(m, l), box, parent: in3D(all) ? multiply(cameraMatrix(p, evaluateCamera(m)), above) : above })
      if (l.type === 'group') visit(l)
    }
  }
  visit(null)
  return out
}
