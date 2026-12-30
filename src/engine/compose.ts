import type { BlendMode, Canvas, Image } from 'canvaskit-wasm'
import { drawBlurred } from '../catalog/effects/helpers.ts'
import { allEffects, effectValues } from '../catalog/effects/index.ts'
import type { Effect } from '../catalog/types.ts'
import type { BlendName, Layer } from '../document/schema.ts'
import { valueAt } from './animate.ts'
import { effectsFor, runEffect } from './effects.ts'
import { chain, groupOf } from './motion.ts'
import { drawPathMask, type Kept, type Moment } from './layers.ts'
import type { Mat } from './matrix.ts'
import { rgbaInfo, type Scope, withScope } from './skia.ts'

/** A see-through picture the size of the frame. `job` draws in project pixels from the frame's centre. */
export function picture(m: Moment, s: Scope, job: (c: Canvas, inner: Moment) => void, below?: Image): Image {
  return s.use(
    m.e.withSurface(m.w, m.h, (surface, c) => {
      c.concat(m.base)
      job(c, { ...m, s, surface, under: undefined, below })
      return surface.makeImageSnapshot()
    }),
  )
}

/** Everything drawn so far, as a picture. What a group draws is all that its layers know of. */
export function behind(m: Moment, s: Scope, through = false): Image {
  m.surface.flush()
  const drawn = s.use(m.surface.makeImageSnapshot()), under = m.under ?? (through ? m.below : undefined)
  if (!under) return drawn
  return s.use(m.e.withSurface(m.w, m.h, (surface, c) => (c.drawImage(under, 0, 0), c.drawImage(drawn, 0, 0), surface.makeImageSnapshot())))
}

/** The part of the frame an effect can change: what is drawn already, plus how far the effect spreads. */
function effectArea(m: Moment, image: Image, fx: Effect, values: Record<string, unknown>): Float32Array {
  return areaAround(m, image, fx.reach?.(values, m.w / m.k, m.h / m.k) ?? Infinity)
}
function areaAround(m: Moment, image: Image, reach: number): Float32Array {
  if (!Number.isFinite(reach)) return m.ck.LTRBRect(0, 0, m.w, m.h)
  const [l, t, r, b] = inkBounds(m, image), pad = Math.ceil(reach * m.k) + 2
  return m.ck.LTRBRect(Math.max(0, l - pad), Math.max(0, t - pad), Math.min(m.w, r + pad), Math.min(m.h, b + pad))
}

/** The smallest box around everything that is not fully see-through. */
function inkBounds(m: Moment, image: Image): [number, number, number, number] {
  const { w, h } = m
  // Reading pixels back from the graphics chip costs more than it saves.
  if (m.e.chip) return [0, 0, w, h]
  const bytes = image.readPixels(0, 0, rgbaInfo(m.ck, w, h, 'Premul')) as Uint8Array
  const px = new Uint32Array(bytes.buffer, bytes.byteOffset, w * h)
  const rowEmpty = (y: number) => {
    for (let i = y * w, end = i + w; i < end; i++) if (px[i]) return false
    return true
  }
  let t = 0, b = h
  while (t < h && rowEmpty(t)) t++
  if (t === h) return [0, 0, 0, 0]
  while (rowEmpty(b - 1)) b--
  let l = w, r = 0
  for (let y = t; y < b; y++) {
    const i = y * w
    for (let x = 0; x < l; x++) if (px[i + x]) l = x
    for (let x = w - 1; x >= r; x--) if (px[i + x]) r = x + 1
  }
  return [l, t, r, b]
}

/** Keeps only the part that holds something, since a kept picture is drawn again for every motion blur sample. Null when all is empty. */
function crop(m: Moment, image: Image): Kept | null {
  // Another handle on the same picture; the types leave clone() out.
  if (m.e.chip) return { image: m.cache!.scope.use((image as Image & { clone(): Image }).clone()), x: 0, y: 0 }
  const [l, t, r, b] = inkBounds(m, image)
  if (r === l) return null
  const surface = m.e.makeSurface(r - l, b - t)
  surface.getCanvas().drawImage(image, -l, -t)
  const small = m.cache!.scope.use(surface.makeImageSnapshot())
  surface.dispose()
  return { image: small, x: l, y: t }
}

const blendMode = (m: Moment, b: BlendName) => {
  const { BlendMode } = m.ck
  if (b === 'normal') return BlendMode.SrcOver
  if (b === 'add') return BlendMode.Plus
  return BlendMode[(b[0]!.toUpperCase() + b.slice(1)) as 'Multiply']
}

const GLASS = new Set(allEffects.filter((x) => x.behind).map((x) => x.id)), isGlass = (l: Layer) => l.effects.some((x) => GLASS.has(x.effect))

type Steps = { world: Mat; /** The time that the layer's keyframes are at. */ own: number; drawSelf(m: Moment, c: Canvas): void; drawMatte(m: Moment, c: Canvas): void }

/** Content, then masks, effects, matte, and last opacity and blend. */
export function composeLayer(m: Moment, c: Canvas, l: Layer, opacity: number, blur: number, steps: Steps): void {
  const { ck } = m, { own } = steps
  // A group that holds an adjustment is a picture of its own, since the adjustment reaches no further than that.
  const adjusts = l.type === 'adjustment', apart = adjusts || (l.type === 'group' && m.scene.layers.some((x) => x.type === 'adjustment' && groupOf(m.scene, x) === l))
  // Glass in a group looks through it, so a group that fades has to know what lies under it.
  const through = l.type === 'group' && m.scene.layers.some((x) => isGlass(x) && x !== l && chain(m.scene, x).includes(l))
  if (!apart && !(through && opacity < 1) && blur < 0.05 && !l.masks.length && !l.effects.length && !l.matte && l.blend === 'normal') {
    if (opacity === 1) return steps.drawSelf(m, c)
    const paint = m.s.use(new ck.Paint())
    paint.setAlphaf(opacity)
    c.saveLayer(paint)
    steps.drawSelf(m, c)
    c.restore()
    return
  }
  const show = ({ image, x, y }: Kept) => {
    const paint = m.s.use(new ck.Paint())
    paint.setAlphaf(opacity)
    paint.setBlendMode(blendMode(m, l.blend))
    c.save()
    c.concat(m.unbase)
    c.drawImage(image, x, y, paint)
    c.restore()
  }
  if (adjusts && !l.effects.length) return
  const kept = m.cache?.images.get(l.id)
  if (kept !== undefined) return kept ? show(kept) : undefined
  // What an adjustment or glass shows depends on everything under it.
  const keep = !adjusts && !through && !isGlass(l) && (m.cache?.still(l) ?? false)
  // Pictures are large; free them per layer rather than at the end of the frame.
  withScope((s) => {
    let image = picture(m, s, (x, inner) => {
      steps.drawSelf(inner, x)
      if (l.masks.length) {
        const keep = s.use(new ck.Paint())
        keep.setBlendMode(ck.BlendMode.DstIn)
        x.saveLayer(keep)
        l.masks.forEach((mask, i) => {
          if (i === 0 && mask.mode === 'subtract') x.drawColor(ck.WHITE, ck.BlendMode.Src)
          drawPathMask(inner, x, mask, own, steps.world, i === 0 && mask.mode !== 'subtract' ? 'add' : mask.mode)
        })
        x.restore()
      }
    }, through ? behind(m, s, true) : undefined)
    const effects = l.effects.length ? effectsFor(m.e, m.dir) : [], reached = image
    if (adjusts) image = behind(m, s)
    for (const use of l.effects) {
      const fx = effects.find((x) => x.id === use.effect)
      if (!fx) continue // `check` reports it; a missing effect must not stop the frame
      const still = m.frameT - l.start - (use.at ?? 0), from = image
      image = s.use(
        m.e.withSurface(m.w, m.h, (surface, x) => {
          const values = effectValues(fx, use, own), clip = effectArea(m, from, fx, values)
          x.clipRect(clip, ck.ClipOp.Intersect, false)
          const draw = { e: m.e, s, c: x, clip, image: from, ...(fx.behind && { behind: behind(m, s, true) }), w: m.w, h: m.h, k: m.k, time: still, seed: m.p.seed }
          if (!runEffect(draw, fx, values, Math.min(1, Math.max(0, still / (use.duration ?? l.end - l.start))))) x.drawImage(from, 0, 0)
          return surface.makeImageSnapshot()
        }),
      )
    }
    const changed = image
    if (adjusts) image = reached
    if (l.matte) {
      const { mode, invert } = l.matte, from = image
      const matte = picture(m, s, (x, inner) => steps.drawMatte(inner, x))
      const cut = s.use(new ck.Paint())
      cut.setBlendMode(invert ? ck.BlendMode.DstOut : ck.BlendMode.DstIn)
      if (mode === 'luma') cut.setColorFilter(s.use(ck.ColorFilter.MakeLuma()))
      image = s.use(
        m.e.withSurface(m.w, m.h, (surface, x) => {
          x.drawImage(from, 0, 0)
          x.drawImage(matte, 0, 0, cut)
          return surface.makeImageSnapshot()
        }),
      )
    }
    if (adjusts) return replace(m, s, c, changed, image, opacity, blendMode(m, l.blend))
    if (blur >= 0.05) {
      const from = image, clip = areaAround(m, from, blur * 1.6)
      // What goes on beyond the frame does not fade out at its edge.
      image = s.use(m.e.withSurface(m.w, m.h, (surface, x) => (x.clipRect(clip, ck.ClipOp.Intersect, false), drawBlurred({ e: m.e, s, c: x, clip, image: from, w: m.w, h: m.h, k: m.k, time: 0, seed: 0 }, from, blur), surface.makeImageSnapshot())))
    }
    if (!keep) return show({ image, x: 0, y: 0 })
    const small = crop(m, image)
    m.cache!.images.set(l.id, small)
    if (small) show(small)
  })
}

/** Puts `changed` in the place of what is on the canvas, as far as `where` is painted. */
function replace(m: Moment, s: Scope, c: Canvas, changed: Image, where: Image, opacity: number, blend: BlendMode) {
  const { ck } = m, plain = blend === ck.BlendMode.SrcOver, paint = (mode: BlendMode, alpha = 1) => {
    const made = s.use(new ck.Paint())
    made.setBlendMode(mode)
    made.setAlphaf(alpha)
    return made
  }
  const part = s.use(m.e.withSurface(m.w, m.h, (surface, x) => (x.drawImage(changed, 0, 0), x.drawImage(where, 0, 0, paint(ck.BlendMode.DstIn)), surface.makeImageSnapshot())))
  c.save()
  c.concat(m.unbase)
  if (plain) c.drawImage(where, 0, 0, paint(ck.BlendMode.DstOut, opacity))
  c.drawImage(part, 0, 0, paint(plain ? ck.BlendMode.Plus : blend, opacity))
  c.restore()
}
