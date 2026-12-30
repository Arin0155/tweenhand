import type { Canvas, RuntimeEffect, Surface } from 'canvaskit-wasm'
import { fromLinear, toLinear } from './animate.ts'
import { type Engine, rgbaInfo, withScope } from './skia.ts'

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => toLinear(i / 255))
const STEPS = 1 << 14
const ENCODED = Float32Array.from({ length: STEPS + 2 }, (_, i) => fromLinear(Math.min(1, i / STEPS)) * 255)
/** A fixed pattern of less than half a step up or down, so that soft gradients do not turn into bands. It has to differ from the one Skia draws gradients with, or the two add up. What was a whole step already stays the same. */
const pattern = (x: number, y: number) => ((52.9829189 * ((0.06711056 * x + 0.00583715 * y) % 1)) % 1) * 0.98 + 0.01

/** Averages `samples` pictures as light, the way a camera's open shutter does, and leaves the result on `target`. What is see-through counts for as much as it can be seen. */
export function average(e: Engine, target: Surface, w: number, h: number, samples: number, draw: (onto: Surface, n: number) => void): void {
  if (e.chip) return averageOnChip(e, target, w, h, samples, draw)
  const info = rgbaInfo(e.ck, w, h), c = target.getCanvas(), sum = new Float32Array(w * h * 4)
  for (let n = 0; n < samples; n++) {
    draw(target, n)
    target.flush()
    const px = c.readPixels(0, 0, info) as Uint8Array
    for (let i = 0; i < px.length; i += 4) {
      const a = px[i + 3]! / 255
      sum[i]! += LINEAR[px[i]!]! * a
      sum[i + 1]! += LINEAR[px[i + 1]!]! * a
      sum[i + 2]! += LINEAR[px[i + 2]!]! * a
      sum[i + 3]! += a
    }
  }
  const out = new Uint8Array(w * h * 4)
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i += 4) {
      const a = sum[i + 3]!
      if (!a) continue
      const f = STEPS / a, up = pattern(x, y)
      for (let n = i; n < i + 3; n++) {
        const at = Math.min(STEPS, sum[n]! * f), low = at | 0, v = ENCODED[low]!
        out[n] = Math.max(0, Math.min(255, v + (ENCODED[low + 1]! - v) * (at - low) + up))
      }
      out[i + 3] = Math.round((a / samples) * 255)
    }
  c.writePixels(out, w, h, 0, 0, info.alphaType, info.colorType, info.colorSpace)
}

const ADD = `uniform shader image; uniform float share;
half4 main(float2 p) {
  float4 all = image.eval(p);
  float3 c = all.a > 0.0 ? all.rgb / all.a : float3(0.0);
  float3 l = mix(c / 12.92, pow((c + 0.055) / 1.055, float3(2.4)), step(0.04045, c));
  return half4(half3(l * all.a * share), half(all.a * share));
}`
const FINISH = `uniform shader image;
half4 main(float2 p) {
  float4 all = image.eval(p);
  if (all.a <= 0.0) return half4(0.0);
  float3 l = clamp(all.rgb / all.a, 0.0, 1.0);
  float3 c = mix(l * 12.92, 1.055 * pow(l, float3(1.0 / 2.4)) - 0.055, step(0.0031308, l));
  float up = fract(52.9829189 * fract(dot(floor(p), float2(0.06711056, 0.00583715)))) * 0.98 - 0.49;
  float a = min(all.a, 1.0);
  return half4(half3(clamp(c * a + up / 255.0, 0.0, a)), half(a));
}`
type Kit = { add: RuntimeEffect; finish: RuntimeEffect; sum: Surface | null; size: string }
const kits = new WeakMap<Engine, Kit>()

function averageOnChip(e: Engine, target: Surface, w: number, h: number, samples: number, draw: (onto: Surface, n: number) => void) {
  const { ck } = e
  let kit = kits.get(e)
  if (!kit) kits.set(e, (kit = { add: ck.RuntimeEffect.Make(ADD)!, finish: ck.RuntimeEffect.Make(FINISH)!, sum: null, size: '' }))
  if (kit.size !== `${w}x${h}`) {
    kit.sum?.dispose()
    kit.sum = ck.MakeRenderTarget(e.chip!, { ...rgbaInfo(ck, w, h, 'Premul'), colorType: ck.ColorType.RGBA_F16 })
    kit.size = `${w}x${h}`
  }
  const { sum, add, finish } = kit
  if (!sum) throw new Error(`could not make a ${w}x${h} drawing surface`)
  const through = (from: Surface, program: RuntimeEffect, values: number[], onto: Canvas, blend: 'Plus' | 'Src') =>
    withScope((s) => {
      const picture = s.use(from.makeImageSnapshot()), paint = s.use(new ck.Paint())
      const shader = s.use(picture.makeShaderOptions(ck.TileMode.Clamp, ck.TileMode.Clamp, ck.FilterMode.Nearest, ck.MipmapMode.None))
      paint.setShader(s.use(program.makeShaderWithChildren(values, [shader])))
      paint.setBlendMode(ck.BlendMode[blend])
      onto.drawPaint(paint)
    })
  sum.getCanvas().clear(ck.TRANSPARENT)
  for (let n = 0; n < samples; n++)
    e.withSurface(w, h, (one) => {
      draw(one, n)
      through(one, add, [1 / samples], sum.getCanvas(), 'Plus')
    })
  through(sum, finish, [], target.getCanvas(), 'Src')
}
