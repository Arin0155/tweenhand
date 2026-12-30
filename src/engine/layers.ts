import type { Canvas, Font, CanvasKit, Image, Paint, Path, Surface } from 'canvaskit-wasm'
import { type Bar, evaluateMoves, type GlyphState, wordsAt } from '../catalog/index.ts'
import { reletter } from '../document/letters.ts'
import type { Fill, Layer, Mask, Project, Scene, ShapeLayer, Stroke, TextLayer } from '../document/schema.ts'
import { assetPath } from '../document/paths.ts'
import { pushedLetters } from './bodies.ts'
import { isKeyed, mixColor, parseColor, valueAt } from './animate.ts'
import { identity, type Mat, multiply, translate } from './matrix.ts'
import { drawParticles } from './particles.ts'
import type { Engine, Scope } from './skia.ts'
import { alongPath, type Glyph, layoutText, pathSize, type TextLayout } from './text.ts'

/** The part of a finished layer picture that holds something, and where its top left corner goes. */
export type Kept = { image: Image; x: number; y: number }

/** Everything drawing needs to know about the moment being drawn. */
export type Moment = {
  e: Engine
  ck: CanvasKit
  s: Scope
  dir: string
  p: Project
  scene: Scene
  /** Seconds into the scene. */
  t: number
  /** The frame's own time. Differs from `t` only while sampling motion blur. */
  frameT: number
  /** Output size, output pixels per project pixel, and the matrix between the two with 0,0 at the frame's centre. */
  w: number
  h: number
  k: number
  base: Mat
  unbase: Mat
  /** What is being drawn on, and what will lie under it, when that is known but not on it. */
  surface: Surface
  under?: Image
  /** The same for what lies under a group that is drawn as a picture of its own. Only glass sees it. */
  below?: Image
  /** Which of the layers across all scenes to draw: those that lie behind the scenes, or the others. */
  part?: 'behind' | 'front'
  /** Layers that are drawn elsewhere. */
  without?: Set<string>
  /** Looks through the camera as it is without its moves, while those are being worked out. */
  plain?: boolean
  /** Every layer where its own settings put it, without physics. */
  free?: boolean
  /** While sampling motion blur: finished pictures of layers that do not change while the shutter is open. */
  cache: { scope: Scope; images: Map<string, Kept | null>; still(l: Layer): boolean } | null
}

export function fillPaint(m: Moment, fill: Fill, t: number, w: number, h: number): Paint {
  const { ck, s } = m
  const paint = s.use(new ck.Paint())
  paint.setAntiAlias(true)
  if (fill.kind === 'solid') {
    paint.setColor(parseColor(valueAt(fill.color, t)))
    return paint
  }
  paint.setDither(true)
  const stops = fill.stops.map((x) => ({ at: valueAt(x.at, t), color: x.color })).sort((a, b) => a.at - b.at), from = valueAt<[number, number]>(fill.from, t), to = valueAt<[number, number]>(fill.to, t)
  const colors = stops.map((x) => new Float32Array(parseColor(valueAt(x.color, t))))
  const at = stops.map((x) => x.at)
  const [x0, y0, x1, y1] = [from[0] * w, from[1] * h, to[0] * w, to[1] * h]
  const clamp = ck.TileMode.Clamp
  const reach = Math.max(Math.hypot(x1 - x0, y1 - y0), 0.001)
  const shader =
    fill.kind === 'linear' ? ck.Shader.MakeLinearGradient([x0, y0], [x1, y1], colors, at, clamp)
    : fill.kind === 'radial' ? ck.Shader.MakeRadialGradient([x0, y0], reach, colors, at, clamp)
    : ck.Shader.MakeSweepGradient(x0, y0, colors, at, clamp)
  paint.setShader(s.use(shader))
  return paint
}

export function strokePaint(m: Moment, stroke: Stroke, t: number): Paint {
  const paint = m.s.use(new m.ck.Paint())
  paint.setAntiAlias(true)
  paint.setStyle(m.ck.PaintStyle.Stroke)
  paint.setStrokeWidth(valueAt(stroke.width, t))
  paint.setStrokeCap(m.ck.StrokeCap[({ round: 'Round', butt: 'Butt', square: 'Square' } as const)[stroke.cap ?? 'round']])
  paint.setStrokeJoin(m.ck.StrokeJoin[({ round: 'Round', miter: 'Miter', bevel: 'Bevel' } as const)[stroke.join ?? 'round']])
  paint.setColor(parseColor(valueAt(stroke.color, t)))
  return paint
}

function shapePath(m: Moment, l: ShapeLayer, t: number, w: number, h: number): Path | null {
  const { ck, s } = m
  if (l.shape === 'path') {
    const p = ck.Path.MakeFromSVGString(valueAt(l.path, t))
    if (l.rule === 'evenodd') p?.setFillType(ck.FillType.EvenOdd)
    return p && s.use(p)
  }
  const b = new ck.PathBuilder(), rect = ck.XYWHRect(0, 0, w, h)
  if (l.shape === 'ellipse') b.addOval(rect)
  else {
    const r = Math.min(valueAt(l.radius, t), w / 2, h / 2)
    b.addRRect(ck.RRectXY(rect, r, r))
  }
  return s.use(b.detachAndDelete())
}

export function drawPathMask(m: Moment, c: Canvas, mask: Mask, t: number, world: Mat, mode: Mask['mode']) {
  const { ck, s } = m, made = ck.Path.MakeFromSVGString(valueAt(mask.path, t))
  if (!made) return
  const path = s.use(made), [l, top, r, b] = path.getBounds() as unknown as [number, number, number, number], cx = (l + r) / 2, cy = (top + b) / 2
  const paint = s.use(new ck.Paint()), feather = valueAt(mask.feather, t), k = valueAt(mask.scale, t)
  paint.setAntiAlias(true)
  if (feather > 0) paint.setMaskFilter(s.use(ck.MaskFilter.MakeBlur(ck.BlurStyle.Normal, feather / 2, true)))
  if (mode === 'subtract') paint.setBlendMode(ck.BlendMode.DstOut)
  c.save()
  if (mode === 'intersect') {
    const keep = s.use(new ck.Paint())
    keep.setBlendMode(ck.BlendMode.DstIn)
    c.saveLayer(keep)
  }
  c.concat(world)
  c.translate(valueAt(mask.x, t) + cx, valueAt(mask.y, t) + cy)
  c.scale(k, k)
  c.translate(-cx, -cy)
  c.drawPath(path, paint)
  if (mode === 'intersect') c.restore()
  c.restore()
}

/** Width and height a layer's anchor and gradients are measured on. */
export function layerSize(m: Moment, l: Layer, t: number): [number, number] {
  if (l.type === 'shape' || l.type === 'image' || l.type === 'recording' || l.type === 'particles') return [valueAt(l.width, t), valueAt(l.height, t)]
  if (l.type === 'text') {
    // The path at its first keyframe, so that the anchor stands still while the path changes.
    const along = l.along && pathSize(m.e, isKeyed(l.along.path) ? l.along.path.keys[0]!.v : l.along.path)
    if (along) return along
    const { width, height } = layoutText(m.e, m.dir, m.p, l, t)
    return [width, height]
  }
  // An adjustment is as large as the frame, so that its masks can be laid out on it.
  return l.type === 'adjustment' ? [m.p.width, m.p.height] : [0, 0]
}

/** Draws a layer's own picture, its box starting at 0,0. `t` is the time its keyframes are at; `drawn` is how much of its line a move shows. */
export function drawLayerContent(m: Moment, c: Canvas, l: Layer, t: number, drawn: [number, number] = [0, 1]): void {
  const { ck, s } = m
  const [w, h] = layerSize(m, l, t)
  if (l.type === 'shape') {
    let path = shapePath(m, l, t, w, h)
    if (!path) return
    const from = Math.min(1, Math.max(0, valueAt(l.trimStart, t))), to = Math.min(1, Math.max(0, valueAt(l.trimEnd, t)))
    if (to <= from) return
    if (from > 0 || to < 1) {
      path = path.makeTrimmed(from, to, false)
      if (!path) return
      s.use(path)
    }
    const share = Math.max(0, drawn[1] - drawn[0])
    if (l.fill && share > 0) {
      const paint = fillPaint(m, l.fill, t, w, h)
      if (share < 1) paint.setAlphaf(paint.getColor()[3]! * share)
      c.drawPath(path, paint)
    }
    const line = share === 1 ? path : share > 0 ? path.makeTrimmed(...drawn, false) : null
    if (line && line !== path) s.use(line)
    if (line && l.stroke && valueAt(l.stroke.width, t) > 0) c.drawPath(line, strokePaint(m, l.stroke, t))
  } else if (l.type === 'image') {
    const file = assetPath(m.dir, l.asset), full = m.e.image(file), image = full && m.e.image(file, shownScale(c, w, h, full.width(), full.height()))
    if (image) {
      const paint = s.use(new ck.Paint())
      c.drawImageRectCubic(image, ck.XYWHRect(0, 0, image.width(), image.height()), ck.XYWHRect(0, 0, w, h), 1 / 3, 1 / 3, paint)
    } else drawMissing(m, c, w, h)
  } else if (l.type === 'recording') {
    const file = assetPath(m.dir, l.asset), f = m.e.files.frames(file, m.p.fps), r = Math.min(valueAt(l.radius, t), w / 2, h / 2), box = ck.XYWHRect(0, 0, w, h)
    // The shutter is open for one picture only: two of them mixed would look like a ghost.
    const n = f && Math.max(0, Math.min(f.count - 1, Math.floor((l.from + (t + m.frameT - m.t) * l.speed) * f.fps + 1e-6))), image = f && m.e.frame(f, n!, shownScale(c, w, h, f.width, f.height))
    if (!image && !m.e.files.stamp(file)) return drawMissing(m, c, w, h)
    c.save()
    c.clipRRect(ck.RRectXY(box, r, r), ck.ClipOp.Intersect, true)
    if (image) c.drawImageRectCubic(image, ck.XYWHRect(0, 0, image.width(), image.height()), box, 1 / 3, 1 / 3, s.use(new ck.Paint()))
    else c.drawRect(box, fillPaint(m, { kind: 'solid', color: '#3a3a40' }, 0, w, h)) // its pictures are being made
    c.restore()
  } else if (l.type === 'particles') drawParticles(m, c, l, t)
  else if (l.type === 'text') drawText(m, c, l, t)
}

/** How large a picture ends up in output pixels compared with its own, along the side that shrinks least. */
function shownScale(c: Canvas, w: number, h: number, width: number, height: number): number {
  const m = c.getTotalMatrix()
  const at = (x: number, y: number) => {
    const d = m[6]! * x + m[7]! * y + m[8]!
    return d < 0.01 ? null : [(m[0]! * x + m[1]! * y + m[2]!) / d, (m[3]! * x + m[4]! * y + m[5]!) / d] as const
  }
  const corners = [at(0, 0), at(w, 0), at(w, h), at(0, h)]
  if (corners.includes(null)) return 1 // partly behind the camera
  const side = (a: number, b: number) => Math.hypot(corners[a]![0] - corners[b]![0], corners[a]![1] - corners[b]![1])
  return Math.max(side(0, 1) / width, side(3, 2) / width, side(0, 3) / height, side(1, 2) / height)
}

function drawMissing(m: Moment, c: Canvas, w: number, h: number) {
  const black = fillPaint(m, { kind: 'solid', color: '#000000' }, 0, w, h)
  const magenta = fillPaint(m, { kind: 'solid', color: '#ff00ff' }, 0, w, h)
  black.setAntiAlias(false)
  magenta.setAntiAlias(false)
  const cell = Math.max(4, Math.min(w, h) / 8)
  c.save()
  c.clipRect(m.ck.XYWHRect(0, 0, w, h), m.ck.ClipOp.Intersect, true)
  c.drawRect(m.ck.XYWHRect(0, 0, w, h), black)
  for (let y = 0; y * cell < h; y++)
    for (let x = y % 2; x * cell < w; x += 2) c.drawRect(m.ck.XYWHRect(x * cell, y * cell, cell, cell), magenta)
  c.restore()
}

/** Horizontal glyph positions when letters are part way between two weights. */
function weightedX(m: Moment, l: TextLayer, t: number, rest: TextLayout, states: GlyphState[]): number[] | null {
  const lightest = Math.min(...states.map((s) => s.weight ?? Infinity)), own = valueAt(l.weight, t)
  if (lightest === Infinity || lightest === own) return null
  const other = layoutText(m.e, m.dir, m.p, l, t, lightest)
  if (other.glyphs.length !== rest.glyphs.length || other.lines.length !== rest.lines.length) return null
  const mix = (i: number, a: number, b: number) => a + (b - a) * (((states[i]!.weight ?? own) - own) / (lightest - own))
  const share = { left: 0, center: 0.5, right: 1 }[l.align], x: number[] = []
  for (const row of rest.lines.keys()) {
    const at = rest.glyphs.flatMap((g, i) => (g.line === row ? [i] : []))
    let cursor = 0
    at.forEach((i, n) => {
      x[i] = cursor
      const next = at[n + 1], step = (o: TextLayout) => (next === undefined ? o.glyphs[i]!.width : o.glyphs[next]!.x - o.glyphs[i]!.x)
      cursor += mix(i, step(rest), step(other))
    })
    for (const i of at) x[i]! += (rest.width - cursor) * share
  }
  return x
}

/** What a swap of words adds to a letter. Null leaves the letter out. */
type Nudge = { x: number; y: number; opacity: number; blur: number; clip: boolean } | null
function drawText(m: Moment, c: Canvas, l: TextLayer, t: number) {
  const now = wordsAt(l, m.t - l.start)
  if (now === l.text) return drawWords(m, c, l, t)
  const share = { left: 0, center: 0.5, right: 1 }[l.align], lay = (text: string) => layoutText(m.e, m.dir, m.p, { ...l, text }, t)
  // Other words line up in the box of the first ones, so the layer keeps its place. On a path they line up by themselves.
  const width = l.along ? null : lay(l.text).width, shift = (x: TextLayout) => (width === null ? 0 : (width - x.width) * share)
  const put = (text: string, layout: TextLayout, nudges?: Nudge[]) => {
    c.save()
    c.translate(shift(layout), 0)
    drawWords(m, c, { ...l, text, letters: reletter(l.text, text, l.letters) }, t, nudges)
    c.restore()
  }
  if (typeof now === 'string') return put(now, lay(now))

  const words = (text: string) => text.split(/\s+/).filter(Boolean), a = words(now.before), b = words(now.after), A = lay(now.before), B = lay(now.after), { mix } = now
  let head = 0, tail = 0
  while (head < Math.min(a.length, b.length) && a[head] === b[head]) head++
  while (tail < Math.min(a.length, b.length) - head && a.at(-1 - tail) === b.at(-1 - tail)) tail++
  const swapped = (o: TextLayout, count: number) => o.glyphs.filter((g) => g.word >= head && g.word < count - tail), kept = (o: TextLayout, word: number) => o.glyphs.filter((g) => g.word === word)
  const middle = (o: TextLayout, own: Glyph[]) => ({ x: (Math.min(...own.map((g) => g.x)) + Math.max(...own.map((g) => g.x + g.width))) / 2 + shift(o), y: own[0]!.y })
  const gone = swapped(A, a.length), come = swapped(B, b.length), from = middle(gone.length ? A : B, gone.length ? gone : come), to = middle(come.length ? B : A, come.length ? come : gone)
  const line = A.lines[0]!, height = line.bottom - line.top, late = Math.min(1, Math.max(0, (mix - 0.4) / 0.6)), early = Math.min(1, Math.max(0, mix / 0.6))
  /** The word that goes and the one that comes share their middle all the way. */
  const look = (own: { x: number; y: number }, there: number, side: number): Nudge => ({
    x: from.x + (to.x - from.x) * mix - own.x, y: from.y + (to.y - from.y) * mix - own.y + (now.style === 'roll' ? height * side * (1 - there) : 0),
    opacity: now.style === 'roll' ? 1 : side < 0 ? 1 - early : late, blur: now.style === 'blur' ? A.size * 0.25 * (1 - there) : 0, clip: now.style === 'roll',
  })
  put(now.before, A, A.glyphs.map((g) => {
    if (gone.includes(g)) return look(from, 1 - mix, -1)
    const word = g.word < head ? g.word : g.word + b.length - a.length, there = kept(B, word)[kept(A, g.word).indexOf(g)]
    return { x: there ? (there.x + shift(B) - g.x - shift(A)) * mix : 0, y: there ? (there.y - g.y) * mix : 0, opacity: 1, blur: 0, clip: false }
  }))
  put(now.after, B, B.glyphs.map((g) => (come.includes(g) ? look(to, mix, 1) : null)))
}

function drawWords(m: Moment, c: Canvas, l: TextLayer, t: number, nudges?: Nudge[]) {
  const { ck, s } = m, layout = layoutText(m.e, m.dir, m.p, l, t), bars: Bar[] = []
  const states = evaluateMoves(l, layout, m.t - l.start, m.p.seed, bars, t)
  const xs = weightedX(m, l, t, layout, states), places = alongPath(m.e, layout, l, t, xs), pushed = pushedLetters(m, l, layout.glyphs.length)
  if (nudges) states.forEach((o, i) => {
    const by = nudges[i]
    if (!by) return void ([o.opacity, o.caretBefore] = [0, null])
    o.matrix = multiply(translate(by.x, by.y), o.matrix ?? identity)
    o.opacity *= by.opacity
    o.blur = Math.hypot(o.blur, by.blur)
    o.clipToLine ||= by.clip
  })

  if (!places && !pushed && !nudges?.includes(null)) for (const b of bars) {
    const left = b.x - b.padX, height = b.bottom - b.top + 2 * b.padY, r = Math.min(b.radius, height / 2)
    c.drawRRect(ck.RRectXY(ck.XYWHRect(left, b.top - b.padY, (b.width + 2 * b.padX) * b.amount, height), r, r), fillPaint(m, { kind: 'solid', color: b.color }, t, 0, 0))
  }

  // On the chip Skia draws letters from soft stamps, which come out thin, unless they are huge. So a letter is made very tall and
  // narrow and then pressed flat. Pressing would also change gradients, lines and blur, so only plain letters go this way.
  const tallness = (x: number, y: number) => {
    const [a, b, tx, d, f, ty, px, py, pw] = c.getTotalMatrix() as [number, number, number, number, number, number, number, number, number]
    const area = (a * (f * pw - ty * py) - b * (d * pw - ty * px) + tx * (d * py - f * px)) / (px * x + py * y + pw) ** 3
    const onScreen = layout.size * Math.sqrt(Math.abs(area))
    if (!(onScreen > 1)) return 1
    // Seen through the camera, Skia judges the size by area, and pressing makes that smaller too.
    const need = px || py ? (330 / onScreen) ** 2 : 1000 / onScreen
    // Pressed flatter than this, thin stems fall out. Such small letters come out a little bold instead, but whole.
    if ((px || py) && need > 128) return 1
    return 2 ** Math.max(0, Math.ceil(Math.log2(need)))
  }
  const put = (g: Glyph, x: number, font: Font, paint: Paint, plain: boolean) => {
    const tall = m.e.chip && plain ? tallness(x, g.y) : 1
    c.save()
    if (tall > 1) {
      font.setSize(layout.size * tall)
      font.setScaleX(1 / tall)
      c.concat([1, 0, x, 0, 1 / tall, g.y, 0, 0, 1])
      c.drawGlyphs([g.id], [0, 0], 0, 0, font, paint)
      font.setSize(layout.size)
      font.setScaleX(1)
    } else {
      // Skia snaps upright letters to whole pixels, so slow text would jump instead of drift. A trace of perspective turns that off.
      c.concat([1, 0, 0, 0, 1, 0, 0, 1e-9, 1])
      c.drawGlyphs([g.id], [0, 0], x, g.y, font, paint)
    }
    c.restore()
  }
  const fonts = new Map<Glyph['typeface'], ReturnType<typeof makeFont>>()
  const makeFont = (face: Glyph['typeface']) => {
    const f = s.use(new ck.Font(face, layout.size))
    f.setSubpixel(true)
    f.setHinting(ck.FontHinting.None)
    f.setLinearMetrics(true)
    return f
  }
  const fontOf = (face: Glyph['typeface']) => {
    let f = fonts.get(face)
    if (!f) fonts.set(face, (f = makeFont(face)))
    return f
  }
  const fontFor = (g: Glyph, i: number) => {
    const w = states[i]!.weight
    // Whole tens of weight: the eye cannot see less, and each weight needs its own font instance.
    const face = w === null ? g.typeface : (layoutText(m.e, m.dir, m.p, l, t, Math.round(w / 10) * 10).glyphs[i]?.typeface ?? g.typeface)
    return fontOf(face)
  }
  const fill = () => fillPaint(m, l.fill, t, layout.width, layout.height)
  const base = l.fill.kind === 'solid' ? valueAt(l.fill.color, t) : null
  const stroke = l.stroke && valueAt(l.stroke.width, t) > 0 ? l.stroke : null

  const paintGlyph = (g: Glyph, i: number, x: number, font = fontFor(g, i)) => {
    const st = states[i]!
    const draw = (paint: Paint, opacity: number, plain = false, blend = ck.BlendMode.SrcOver) => {
      if (opacity <= 0) return
      paint.setAlphaf(paint.getColor()[3]! * opacity)
      const blur = st.blur > 0.05
      if (blur && m.e.chip) {
        // Letters with a blurred paint can vanish on the chip, so the finished letter is blurred instead.
        const layer = s.use(new ck.Paint()), pad = paint.getStrokeWidth() + 2
        layer.setImageFilter(s.use(ck.ImageFilter.MakeBlur(st.blur / 2, st.blur / 2, ck.TileMode.Decal, null)))
        layer.setBlendMode(blend)
        c.saveLayer(layer, ck.LTRBRect(x + g.ink[0] - pad, g.y + g.ink[1] - pad, x + g.ink[2] + pad, g.y + g.ink[3] + pad))
        put(g, x, font, paint, plain)
        return c.restore()
      }
      if (blur) paint.setMaskFilter(s.use(ck.MaskFilter.MakeBlur(ck.BlurStyle.Normal, st.blur / 2, true)))
      paint.setBlendMode(blend)
      put(g, x, font, paint, plain)
    }
    const color = st.tints.length ? st.tints.reduce((from, x) => mixColor(from, x.to, x.amount), base ?? st.tints[0]!.to) : null
    const paint = color ? fillPaint(m, { kind: 'solid', color }, t, 0, 0) : fill()
    if (stroke) draw(strokePaint(m, stroke, t), st.opacity)
    draw(paint, st.opacity * (1 - st.outline), !!color || l.fill.kind === 'solid')
    if (st.outline > 0) {
      // The line thins away as the fill arrives, so the two never show as a grey double edge.
      const line = color ? fillPaint(m, { kind: 'solid', color }, t, 0, 0) : fill(), wide = st.outlineWidth * Math.min(1, st.outline * 2)
      line.setStyle(ck.PaintStyle.Stroke)
      line.setStrokeWidth(wide * 2)
      // Letters may be built from overlapping parts whose edges cross inside. Cutting out the letter leaves its outer edge.
      const inside = s.use(new ck.Paint()), pad = wide + st.blur * 2 + 2
      inside.setAntiAlias(true)
      c.saveLayer(null as never, ck.LTRBRect(x + g.ink[0] - pad, g.y + g.ink[1] - pad, x + g.ink[2] + pad, g.y + g.ink[3] + pad))
      draw(line, st.opacity)
      draw(inside, 1, true, ck.BlendMode.DstOut)
      c.restore()
    }
  }

  /** Other characters in the place of a letter, set in the same type. */
  const paintShown = (g: Glyph, i: number, x: number) => {
    const st = states[i]!, other = layoutText(m.e, m.dir, m.p, { ...l, text: st.show!, align: 'left', width: null }, t, st.weight === null ? undefined : Math.round(st.weight / 10) * 10)
    for (const o of other.glyphs) paintGlyph({ ...o, y: g.y }, i, st.showAt + x - g.x - other.width / 2 + o.x, fontOf(o.typeface))
  }

  const plain = !xs && !places && !pushed && !stroke && states.every((x) => !x.matrix && x.opacity === 1 && !x.blur && !x.tints.length && !x.outline && !x.clipToLine && !x.caret && !x.caretBefore && x.show === null && x.weight === null)
  if (plain) {
    const paint = fill()
    layout.glyphs.forEach((g, i) => put(g, g.x, fontFor(g, i), paint, l.fill.kind === 'solid'))
  } else layout.glyphs.forEach((g, i) => {
    const st = states[i]!, line = layout.lines[g.line]!, x = xs ? xs[i]! : g.x
    if ((st.opacity <= 0 && !st.caretBefore) || (places && !places[i])) return
    c.save()
    if (pushed) c.concat(pushed[i]!)
    if (places) c.concat(places[i]!)
    if (st.clipToLine) c.clipRect(ck.LTRBRect(-1e5, line.top, 1e5, line.bottom), ck.ClipOp.Intersect, true)
    if (st.matrix) c.concat(st.matrix)
    if (st.opacity > 0) st.show === null ? paintGlyph(g, i, x) : paintShown(g, i, x)
    const caret = (left: number, color: string) => c.drawRect(ck.XYWHRect(left, line.baseline - layout.capHeight * 1.12, layout.size * 0.06, layout.capHeight * 1.24), fillPaint(m, { kind: 'solid', color }, t, 0, 0))
    if (st.caretBefore) caret(x, st.caretBefore)
    if (st.caret) caret(x + g.width + layout.size * 0.06, st.caret)
    c.restore()
  })
}
