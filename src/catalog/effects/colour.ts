import { color, type Effect, number } from '../types.ts'

export const colorSplit: Effect = {
  id: 'colorSplit', name: 'Colour split', tags: ['glitch', 'chromatic aberration', 'rgb', 'impact', 'bold'], description: 'Pulls red and blue apart. Short bursts on impacts; tiny amounts feel like a lens.',
  reach: (p) => p.amount,
  params: [number('amount', 'Amount (px)', 8, 0, 500), number('angle', 'Angle (degrees)', 0, -360, 360)],
  sksl: `uniform shader image; uniform float amount; uniform float angle;
half4 main(float2 p) {
  float2 d = amount * float2(cos(radians(angle)), sin(radians(angle)));
  half4 r = image.eval(p - d), g = image.eval(p), b = image.eval(p + d);
  return half4(r.r, g.g, b.b, max(r.a, max(g.a, b.a)));
}`,
}
export const flowGradient: Effect = {
  id: 'flowGradient', name: 'Flowing gradient', tags: ['mesh', 'background', 'colour', 'ambient', 'premium', 'saas'],
  description: 'Fills the layer with four slowly mixing colours, like a living mesh gradient. Put it on a frame-sized shape for a background.',
  reach: () => 0,
  params: [color('color1', 'Colour 1', '#0b1026'), color('color2', 'Colour 2', '#3a2bff'), color('color3', 'Colour 3', '#ff5c8a'), color('color4', 'Colour 4', '#12c2e9'), number('speed', 'Speed', 0.25, 0, 5), number('scale', 'Scale', 1.2, 0.05, 20)],
  fills: true,
  sksl: `uniform shader image; uniform float2 size; uniform float time; uniform float4 color1; uniform float4 color2; uniform float4 color3; uniform float4 color4; uniform float speed; uniform float scale;
half4 main(float2 p) {
  float2 uv = p / size.y * scale;
  float t = time * speed * 2;
  for (int i = 1; i < 4; i++) {
    float f = float(i);
    uv.x += 0.55 / f * sin(f * 1.7 * uv.y + t + f * 1.3);
    uv.y += 0.45 / f * cos(f * 1.5 * uv.x + t * 0.8 + f * 2.1);
  }
  float a = smoothstep(0.0, 1.0, 0.5 + 0.5 * sin(uv.x * 1.9 + t * 0.3));
  float b = smoothstep(0.0, 1.0, 0.5 + 0.5 * sin(uv.y * 1.7 - t * 0.2 + 1.7));
  float3 col = mix(mix(color1.rgb, color2.rgb, a), mix(color3.rgb, color4.rgb, a), b);
  float alpha = image.eval(p).a;
  return half4(half3(col) * alpha, alpha);
}`,
}
export const adjust: Effect = {
  id: 'adjust', name: 'Colour adjust', tags: ['brightness', 'contrast', 'saturation', 'grade', 'tint', 'hue', 'warm', 'cold', 'duotone'],
  description: 'Brightness, contrast, saturation, hue, warmth and a tint. On an adjustment layer it gives everything under it one look.',
  reach: () => 0,
  params: [number('brightness', 'Brightness', 0, -1, 1), number('contrast', 'Contrast', 0, -1, 1), number('saturation', 'Saturation', 0, -1, 1), number('hue', 'Hue (degrees)', 0, -360, 360), number('warmth', 'Warmth', 0, -1, 1), color('tint', 'Tint', '#ffffff'), number('amount', 'Tint amount', 0, 0, 1)],
  sksl: `uniform shader image; uniform float brightness; uniform float contrast; uniform float saturation; uniform float hue; uniform float warmth; uniform float4 tint; uniform float amount;
half4 main(float2 p) {
  float4 c = image.eval(p);
  if (c.a <= 0 || abs(brightness) + abs(contrast) + abs(saturation) + abs(hue) + abs(warmth) + amount == 0) return c;
  float3 v = c.rgb / c.a, grey = float3(0.57735);
  float a = radians(hue);
  v = v * cos(a) + cross(grey, v) * sin(a) + grey * dot(grey, v) * (1 - cos(a));
  v += float3(0.18, 0.03, -0.18) * warmth;
  float light = dot(v, float3(0.2126, 0.7152, 0.0722));
  v = mix(float3(light), v, 1 + saturation);
  v = (v - 0.5) * (contrast > 0 ? 1 + 2 * contrast : 1 + contrast) + 0.5 + brightness * 0.6;
  v = mix(clamp(v, 0, 1), tint.rgb, amount * tint.a);
  return half4(half3(v) * c.a, c.a);
}`,
}
const POINTS: [string, number, number][] = [['#3a2bff', 0.15, 0.2], ['#ff5c8a', 0.85, 0.15], ['#12c2e9', 0.8, 0.9], ['#ffb35c', 0.2, 0.85], ['#0b1026', 0.5, 0.5]]
export const pointGradient: Effect = {
  id: 'pointGradient', name: 'Point gradient', tags: ['mesh', 'background', 'colour', 'freeform', 'premium', 'saas'],
  description: 'Fills the layer with five colours that each spread from a point you place. Points are measured across the whole frame, 0 to 1, and can have keyframes.',
  reach: () => 0,
  params: [...POINTS.flatMap(([value, x, y], i) => [color(`color${i + 1}`, `Colour ${i + 1}`, value), number(`x${i + 1}`, `Point ${i + 1} across`, x, -1, 2), number(`y${i + 1}`, `Point ${i + 1} down`, y, -1, 2)]), number('softness', 'Softness', 0.5, 0, 1), number('drift', 'Drift', 0, 0, 1)],
  fills: true,
  sksl: `uniform shader image; uniform float2 size; uniform float time; uniform float softness; uniform float drift;
${POINTS.map((_, i) => `uniform float4 color${i + 1}; uniform float x${i + 1}; uniform float y${i + 1};`).join('\n')}
float2 wander(float i) { return drift * 0.35 * float2(sin(time * 0.9 + i * 2.4), cos(time * 0.7 + i * 1.7)); }
float share(float2 uv, float x, float y, float i) {
  float2 d = (uv - float2(x, y) - wander(i)) * float2(size.x / size.y, 1);
  return pow(dot(d, d) + 0.004, -mix(3.0, 0.8, softness));
}
half4 main(float2 p) {
  float2 uv = p / size;
  float3 sum = float3(0);
  float all = 0, w = 0;
${POINTS.map((_, i) => `  w = share(uv, x${i + 1}, y${i + 1}, ${i + 1}.0); sum += color${i + 1}.rgb * w; all += w;`).join('\n')}
  float alpha = image.eval(p).a;
  return half4(half3(sum / all) * alpha, alpha);
}`,
}
