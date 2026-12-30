import type { Image, Paint, RuntimeEffect, Shader } from 'canvaskit-wasm'
import { seeded } from '../../engine/animate.ts'
import type { Engine } from '../../engine/skia.ts'
import type { EffectDraw } from '../types.ts'

const PAD = 30

/** Draws a blurred copy. Big blurs run on a shrunken picture, which looks the same and is many times faster. */
export function drawBlurred(x: EffectDraw, image: Image, radius: number, paint?: Paint) {
  const { ck } = x.e, sigma = (radius * x.k) / 2, brush = paint ?? x.s.use(new ck.Paint())
  if (sigma < 0.1) {
    x.c.drawImage(image, 0, 0, brush)
    return
  }
  const shrink = Math.min(16, 2 ** Math.max(0, Math.floor(Math.log2(sigma / 3))))
  const w = Math.ceil(x.w / shrink), h = Math.ceil(x.h / shrink)
  const source = shrink > 1 ? x.s.use(image.makeCopyWithDefaultMipmaps()) : image
  // The picture's edge pixels fill a border around it, so blurring never fades out at the edge of the frame.
  const shader = x.s.use(source.makeShaderOptions(ck.TileMode.Clamp, ck.TileMode.Clamp, ck.FilterMode.Linear, shrink > 1 ? ck.MipmapMode.Nearest : ck.MipmapMode.None))
  const fill = x.s.use(new ck.Paint())
  fill.setShader(shader)
  fill.setImageFilter(x.s.use(ck.ImageFilter.MakeBlur(sigma / shrink, sigma / shrink, ck.TileMode.Decal, null)))
  const soft = x.s.use(
    x.e.withSurface(w + 2 * PAD, h + 2 * PAD, (surface, c) => {
      const [l, t, r, b] = x.clip as unknown as [number, number, number, number]
      c.clipRect(ck.LTRBRect(Math.floor(l / shrink), Math.floor(t / shrink), Math.ceil(r / shrink) + 2 * PAD, Math.ceil(b / shrink) + 2 * PAD), ck.ClipOp.Intersect, false)
      c.saveLayer(fill)
      const plain = x.s.use(new ck.Paint())
      plain.setShader(shader)
      c.translate(PAD, PAD)
      c.scale(1 / shrink, 1 / shrink)
      c.drawPaint(plain)
      c.restore()
      return surface.makeImageSnapshot()
    }),
  )
  brush.setDither(true)
  x.c.save()
  x.c.scale(shrink, shrink)
  x.c.drawImageOptions(soft, -PAD, -PAD, ck.FilterMode.Linear, ck.MipmapMode.None, brush)
  x.c.restore()
}

/** Averages a picture with moved copies of itself; `passes` steps give 2^passes evenly spread copies. */
export function smear(x: EffectDraw, passes: number, move: (c: EffectDraw['c'], step: number, side: -1 | 1) => void) {
  const { ck } = x.e, half = x.s.use(new ck.Paint())
  half.setAlphaf(0.5)
  half.setBlendMode(ck.BlendMode.Plus)
  let image = x.image
  for (let i = 0; i < passes; i++) {
    const from = image, shader = x.s.use(from.makeShaderOptions(ck.TileMode.Clamp, ck.TileMode.Clamp, ck.FilterMode.Linear, ck.MipmapMode.None))
    half.setShader(shader)
    image = x.s.use(
      x.e.withSurface(x.w, x.h, (surface, c) => {
        c.clipRect(x.clip, ck.ClipOp.Intersect, false)
        for (const side of [-1, 1] as const) {
          c.save()
          move(c, 2 ** -(i + 2), side)
          c.drawPaint(half)
          c.restore()
        }
        return surface.makeImageSnapshot()
      }),
    )
  }
  x.c.drawImage(image, 0, 0)
}

const programs = new WeakMap<Engine, Map<string, RuntimeEffect>>()
/** A shader from code of our own, which is compiled once. The values go in the order in which the code names them. */
export function shaderOf(e: Engine, code: string, values: number[], pictures: Shader[]): Shader {
  let known = programs.get(e)
  if (!known) programs.set(e, (known = new Map()))
  let program = known.get(code)
  if (!program) {
    let why = ''
    const made = e.ck.RuntimeEffect.Make(code, (m) => (why = m))
    if (!made) throw new Error(`a built-in effect could not be compiled: ${why}`)
    known.set(code, (program = made))
  }
  return program.makeShaderWithChildren(values, pictures)
}

const tiles = new WeakMap<Engine, Image>()
/** Red and green are chance. Reading it is many times faster than working chance out for every pixel, and the chip and the processor agree on it. */
export function chanceTile(e: Engine): Image {
  let tile = tiles.get(e)
  if (!tile) {
    const n = 256, px = new Uint8Array(n * n * 4).fill(255)
    for (let i = 0; i < n * n; i++) px[i * 4] = seeded(21, i) * 256, px[i * 4 + 1] = seeded(22, i) * 256
    tile = e.ck.MakeImage({ width: n, height: n, colorType: e.ck.ColorType.RGBA_8888, alphaType: e.ck.AlphaType.Opaque, colorSpace: e.ck.ColorSpace.SRGB }, px, n * 4)!
    tiles.set(e, tile)
  }
  return tile
}
