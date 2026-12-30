import type { Image, Shader } from 'canvaskit-wasm'
import { seeded } from '../../engine/animate.ts'
import type { Engine } from '../../engine/skia.ts'
import { boolean, type Effect, number } from '../types.ts'
import { chanceTile, shaderOf } from './helpers.ts'

const noise = new WeakMap<Engine, Image>()
function noiseTile(e: Engine): Image {
  let tile = noise.get(e)
  if (!tile) {
    const n = 256, px = new Uint8Array(n * n * 4)
    for (let i = 0; i < n * n; i++) {
      const v = seeded(11, i) + seeded(12, i) - 1
      px.set([v > 0 ? 255 : 0, v > 0 ? 255 : 0, v > 0 ? 255 : 0, Math.abs(v) * 255], i * 4)
    }
    tile = e.ck.MakeImage({ width: n, height: n, colorType: e.ck.ColorType.RGBA_8888, alphaType: e.ck.AlphaType.Unpremul, colorSpace: e.ck.ColorSpace.SRGB }, px, n * 4)!
    noise.set(e, tile)
  }
  return tile
}
export const grain: Effect = {
  id: 'grain', name: 'Grain', tags: ['film', 'texture', 'noise', 'premium'], description: 'Moving film grain. A little hides banding in gradients and makes flat colour feel physical.',
  reach: () => 0,
  params: [number('amount', 'Amount', 0.12, 0, 1), number('size', 'Size (px)', 1.5, 0.5, 20)],
  draw(x, p) {
    const { ck } = x.e, tick = Math.floor(x.time * 24 + 1e-6), scale = p.size * x.k, paint = x.s.use(new ck.Paint())
    const dx = seeded(x.seed, 'grain x', tick) * 256, dy = seeded(x.seed, 'grain y', tick) * 256
    paint.setShader(x.s.use(noiseTile(x.e).makeShaderOptions(ck.TileMode.Repeat, ck.TileMode.Repeat, ck.FilterMode.Linear, ck.MipmapMode.None, [scale, 0, -dx * scale, 0, scale, -dy * scale, 0, 0, 1])))
    paint.setAlphaf(p.amount)
    paint.setBlendMode(ck.BlendMode.SrcATop)
    x.c.drawImage(x.image, 0, 0)
    x.c.drawPaint(paint)
  },
}
export const ripple: Effect = {
  id: 'ripple', name: 'Ripple', tags: ['water', 'distort', 'wave', 'liquid'], description: 'Bends the picture in moving waves. Animate the amount to zero to settle.',
  reach: (p) => p.amount,
  params: [number('amount', 'Amount (px)', 10, 0, 500), number('wavelength', 'Wavelength (px)', 160, 4, 4000), number('speed', 'Waves per second', 0.6, -20, 20), number('angle', 'Angle (degrees)', 90, -360, 360)],
  sksl: `uniform shader image; uniform float time; uniform float amount; uniform float wavelength; uniform float speed; uniform float angle;
half4 main(float2 p) {
  float2 dir = float2(cos(radians(angle)), sin(radians(angle)));
  float w = sin(6.2831853 * (dot(p, dir) / wavelength - time * speed));
  return image.eval(p + float2(-dir.y, dir.x) * w * amount);
}`,
}
export const displace: Effect = {
  id: 'displace', name: 'Displace', tags: ['liquid', 'heat', 'paper', 'distort', 'turbulence', 'organic', 'rough'],
  description: 'Pushes the picture about by moving noise. Large and slow looks liquid, small and still looks like torn paper, small and quick like heat.',
  reach: (p) => p.amount,
  params: [number('amount', 'Amount (px)', 40, 0, 1000), number('size', 'Size of the noise (px)', 200, 2, 4000), number('speed', 'Speed', 0.3, 0, 10), number('detail', 'Detail', 2, 1, 5)],
  draw(x, p) {
    if (!p.amount) return void x.c.drawImage(x.image, 0, 0)
    const { ck } = x.e, clamp = ck.TileMode.Clamp, amount = p.amount * x.k, size = p.size * x.k, paint = () => x.s.use(new ck.Paint())
    const chance = x.s.use(chanceTile(x.e).makeShaderOptions(ck.TileMode.Repeat, ck.TileMode.Repeat, ck.FilterMode.Nearest, ck.MipmapMode.None)), image = x.s.use(x.image.makeShaderOptions(clamp, clamp, ck.FilterMode.Linear, ck.MipmapMode.None)), full = paint()
    // Noise is slow to work out, and smooth. Unless it is fine or pushes far, a quarter of its size will do.
    if (amount <= 128 && size / 2 ** Math.ceil(p.detail - 1) >= 4 * SMALLER) {
      const field = paint()
      field.setShader(x.s.use(shaderOf(x.e, `${CHANCE}half4 main(float2 p) { return half4(field(p * ${SMALLER}), 0, 1); }`, [x.time * p.speed, size, p.detail], [chance])))
      const small = x.s.use(x.e.withSurface(Math.ceil(x.w / SMALLER) + 1, Math.ceil(x.h / SMALLER) + 1, (surface, c) => (c.drawPaint(field), surface.makeImageSnapshot())))
      full.setShader(x.s.use(shaderOf(x.e, 'uniform shader image; uniform shader push; uniform float amount;\nhalf4 main(float2 p) { return image.eval(p + amount * (float2(push.eval(p).rg) * 2 - 1)); }', [amount], [image, x.s.use(small.makeShaderOptions(clamp, clamp, ck.FilterMode.Linear, ck.MipmapMode.None, [SMALLER, 0, 0, 0, SMALLER, 0, 0, 0, 1]))])))
    } else full.setShader(x.s.use(shaderOf(x.e, `${CHANCE}uniform shader image; uniform float amount;\nhalf4 main(float2 p) { return image.eval(p + amount * (field(p) * 2 - 1)); }`, [x.time * p.speed, size, p.detail, amount], [chance, image])))
    x.c.drawPaint(full)
  },
}
const SMALLER = 4
const CHANCE = `uniform shader chance; uniform float time; uniform float size; uniform float detail;
// Two numbers of smooth noise. Every whole step of time reads another part of the picture of chance.
float2 slice(float2 cell, float2 f, float z) {
  float2 at = cell + 0.5 + mod(z, 256) * float2(37, 71);
  return mix(mix(chance.eval(at).rg, chance.eval(at + float2(1, 0)).rg, f.x), mix(chance.eval(at + float2(0, 1)).rg, chance.eval(at + float2(1, 1)).rg, f.x), f.y);
}
float2 noise(float2 at, float z) {
  float2 cell = floor(at), f = at - cell;
  f = f * f * f * (f * (f * 6 - 15) + 10);
  return mix(slice(cell, f, floor(z)), slice(cell, f, floor(z) + 1), smoothstep(0, 1, fract(z)));
}
float2 field(float2 p) {
  float2 sum = float2(0), at = p / size;
  float all = 0, part = 1, z = time;
  for (int i = 0; i < 5; i++) {
    if (float(i) >= detail) break;
    float w = part * min(1, detail - float(i));
    sum += noise(at, z) * w;
    all += w;
    at = at * 2 + float2(17, 31);
    z = z * 2 + 7;
    part *= 0.5;
  }
  return sum / all;
}
`
export const pixelate: Effect = {
  id: 'pixelate', name: 'Pixelate', tags: ['mosaic', 'retro', 'blocks', 'halftone', 'dots', 'led', 'digital'],
  description: 'Large square pixels, or round dots like an LED wall. The cells stand still while the layer moves behind them. Animate the size for a digital reveal.',
  reach: (p) => p.size,
  params: [number('size', 'Size (px)', 24, 1, 500), boolean('round', 'Dots', false)],
  draw(x, p) {
    const { ck } = x.e, size = p.size * x.k, clamp = ck.TileMode.Clamp
    if (size <= 1) return void x.c.drawImage(x.image, 0, 0)
    // Cells are counted from the middle of the frame, so that a growing size grows evenly to all sides.
    const across = Math.ceil(x.w / size / 2) + 1, down = Math.ceil(x.h / size / 2) + 1, w = across * 2, h = down * 2, left = x.w / 2 - across * size, top = x.h / 2 - down * size
    // Halved until a cell is small, then the average of 64 points of it. The chip chooses ready-made smaller pictures in its own way, so none are used.
    const linear = (image: Image, half = false) => x.s.use(image.makeShaderOptions(clamp, clamp, ck.FilterMode.Linear, ck.MipmapMode.None, half ? [0.5, 0, 0, 0, 0.5, 0, 0, 0, 1] : undefined))
    const paintOn = (w: number, h: number, shader: Shader) => x.s.use(x.e.withSurface(w, h, (surface, c) => {
      const plain = x.s.use(new ck.Paint())
      plain.setShader(shader)
      c.drawPaint(plain)
      return surface.makeImageSnapshot()
    }))
    let fine = x.image, by = 1
    for (; size / by > 16; by *= 2) fine = paintOn(Math.ceil(fine.width() / 2), Math.ceil(fine.height() / 2), linear(fine, true))
    const small = paintOn(w, h, x.s.use(shaderOf(x.e, AVERAGE, [left / by, top / by, size / by], [linear(fine)])))
    const shader = shaderOf(x.e, CELLS, [left, top, size, p.round ? 1 : 0], [x.s.use(small.makeShaderOptions(clamp, clamp, ck.FilterMode.Nearest, ck.MipmapMode.None))]), paint = x.s.use(new ck.Paint())
    paint.setShader(x.s.use(shader))
    x.c.drawPaint(paint)
  },
}
const AVERAGE = `uniform shader image; uniform float2 corner; uniform float size;
half4 main(float2 p) {
  float4 sum = float4(0);
  for (int y = 0; y < 8; y++) for (int x = 0; x < 8; x++) sum += image.eval(corner + (p - 0.5 + (float2(float(x), float(y)) + 0.5) / 8) * size);
  return half4(sum / 64);
}`
const CELLS = `uniform shader cells; uniform float2 corner; uniform float size; uniform float dots;
half4 main(float2 p) {
  float2 at = (p - corner) / size, cell = floor(at) + 0.5;
  half4 c = cells.eval(cell);
  if (dots < 0.5) return c;
  return c * clamp((0.46 - length(at - cell)) * size + 0.5, 0, 1);
}`
