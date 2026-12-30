import type { Image } from 'canvaskit-wasm'
import { parseColor } from '../../engine/animate.ts'
import { color, type Effect, number } from '../types.ts'
import { drawBlurred, shaderOf } from './helpers.ts'

export const glow: Effect = {
  id: 'glow', name: 'Glow', tags: ['light', 'neon', 'bloom', 'premium'], description: 'Light bleeds out of bright areas. Best on dark backgrounds.',
  reach: (p) => p.radius * 2.6 * 1.6,
  params: [number('radius', 'Radius (px)', 40, 0, 400), number('intensity', 'Intensity', 0.8, 0, 2)],
  draw(x, p) {
    x.c.drawImage(x.image, 0, 0)
    for (const [size, share] of [[1, 0.6], [2.6, 0.5]] as const) {
      const paint = x.s.use(new x.e.ck.Paint())
      paint.setBlendMode(x.e.ck.BlendMode.Screen)
      paint.setAlphaf(Math.min(1, p.intensity * share))
      drawBlurred(x, x.image, p.radius * size, paint)
    }
  },
}
export const shadow: Effect = {
  id: 'shadow', name: 'Shadow', tags: ['depth', 'card', 'ui', 'lift'], description: 'Soft shadow under the layer. Large blur and low opacity look most natural.',
  reach: (p) => p.blur * 1.6 + Math.max(Math.abs(p.x), Math.abs(p.y)),
  params: [number('x', 'Across (px)', 0, -1000, 1000), number('y', 'Down (px)', 18, -1000, 1000), number('blur', 'Blur (px)', 40, 0, 400), number('opacity', 'Opacity', 0.45, 0, 1), color('color', 'Colour', '#000000')],
  draw(x, p) {
    const { ck } = x.e, paint = x.s.use(new ck.Paint())
    paint.setColorFilter(x.s.use(ck.ColorFilter.MakeBlend(parseColor(p.color), ck.BlendMode.SrcIn)))
    paint.setAlphaf(p.opacity)
    x.c.save()
    x.c.translate(p.x * x.k, p.y * x.k)
    drawBlurred(x, x.image, p.blur, paint)
    x.c.restore()
    x.c.drawImage(x.image, 0, 0)
  },
}
export const lightSweep: Effect = {
  id: 'lightSweep', name: 'Light sweep', tags: ['shine', 'glint', 'logo', 'premium'], description: 'A band of light crosses the layer. Animate position from 0 to 1.',
  reach: () => 0,
  params: [number('position', 'Position (0 to 1)', 0.5, -1, 2), number('angle', 'Angle (degrees)', 25, -90, 90), number('width', 'Width (px)', 140, 1, 4000), number('intensity', 'Intensity', 0.7, 0, 3), color('color', 'Colour', '#ffffff')],
  sksl: `uniform shader image; uniform float2 size; uniform float position; uniform float angle; uniform float width; uniform float intensity; uniform float4 color;
half4 main(float2 p) {
  half4 c = image.eval(p);
  float a = radians(angle);
  float2 dir = float2(cos(a), sin(a));
  float reach = abs(dir.x) * size.x + abs(dir.y) * size.y;
  float along = dot(p - size / 2, dir) - (position - 0.5) * (reach + 2 * width);
  float band = exp(-4 * along * along / (width * width));
  return half4(min(c.rgb + color.rgb * band * intensity * c.a, c.aaa), c.a);
}`,
}

// “wide” and “thin” are the shape, softened: about 0.5 on its rim and 1 inside. The slope points inwards, and the value tells how far inside a point is.
const GLASS = `uniform shader back; uniform shader image; uniform shader wide; uniform shader thin; uniform float width; uniform float bend; uniform float4 tint; uniform float shine; uniform float k;
half4 main(float2 p) {
  float shape = image.eval(p).a;
  if (shape <= 0) return half4(0);
  float d = max(width * k * 0.25, 1), outside = 2 * (1 - wide.eval(p).a), far = outside * outside;
  float2 way = float2(wide.eval(p + float2(d, 0)).a - wide.eval(p - float2(d, 0)).a, wide.eval(p + float2(0, d)).a - wide.eval(p - float2(0, d)).a);
  float4 c = back.eval(p + way / (length(way) + 0.03) * bend * k * far / (0.6 + 0.4 * far));
  c = c * (1 - tint.a) + float4(tint.rgb, 1) * tint.a;
  d = max(k, 1);
  float2 rimWay = float2(thin.eval(p + float2(d, 0)).a - thin.eval(p - float2(d, 0)).a, thin.eval(p + float2(0, d)).a - thin.eval(p - float2(0, d)).a);
  float light = dot(rimWay / (length(rimWay) + 0.001), float2(0.6, 0.8));
  float rim = clamp(shine * (1 - smoothstep(0.45, 0.85, thin.eval(p).a)) * (0.25 + 0.75 * light * light), 0, 1);
  c = c * (1 - rim) + rim;
  return half4(c * shape);
}`
export const glass: Effect = {
  id: 'glass', name: 'Glass', tags: ['frosted', 'blur', 'liquid', 'card', 'ui', 'premium', 'refraction'],
  description: 'Turns the layer into a pane of glass: what lies behind it shows through, softened and bent near the rim. Only the shape of the layer counts, its own colours do not show. Put text and icons in layers above it.',
  behind: true,
  reach: () => 0,
  params: [number('blur', 'Blur (px)', 24, 0, 400), number('bend', 'Bend at the rim (px)', 30, -500, 500), number('edge', 'Width of the rim (px)', 40, 0, 500), color('tint', 'Tint', '#ffffff22'), number('shine', 'Shine', 0.5, 0, 1)],
  draw(x, p) {
    const { ck } = x.e, behind = x.behind ?? x.image, width = Math.max(4, p.edge), clamp = ck.TileMode.Clamp
    const soft = (image: Image, radius: number) => x.s.use(x.e.withSurface(x.w, x.h, (surface, c) => (drawBlurred({ ...x, c }, image, radius), surface.makeImageSnapshot())))
    const seen = p.blur > 0 ? soft(behind, p.blur) : behind
    const shader = shaderOf(x.e, GLASS, [width, p.bend, ...parseColor(p.tint), p.shine, x.k], [seen, x.image, soft(x.image, width), soft(x.image, 5)].map((i) => x.s.use(i.makeShaderOptions(clamp, clamp, ck.FilterMode.Linear, ck.MipmapMode.None))))
    const paint = x.s.use(new ck.Paint())
    paint.setShader(x.s.use(shader))
    x.c.drawPaint(paint)
  },
}
