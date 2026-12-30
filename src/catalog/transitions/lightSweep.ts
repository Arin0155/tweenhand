import { parseColor } from '../../engine/animate.ts'
import { color, number, type Transition } from '../types.ts'
import { crossing, through } from './helpers.ts'

export const lightSweep: Transition = {
  id: 'lightSweep', name: 'Light sweep', tags: ['shine', 'glint', 'flash', 'premium', 'logo'],
  description: 'A band of light crosses the frame and leaves the next scene behind it.',
  params: [color('color', 'Colour', '#ffffff'), number('angle', 'Angle (degrees)', 20, -360, 360), number('width', 'Width (share of the frame)', 0.4, 0.02, 2)],
  draw(x, { color, angle, width }) {
    const { ck } = x.e, band = (width * x.w) / 2, { at, far, turned } = crossing(x, angle, band), edge = x.s.use(new ck.Paint()), light = x.s.use(new ck.Paint())
    through(x, band / 4, (c) => turned(c, () => c.drawRect(ck.LTRBRect(-far, -far, at, far), edge)))
    const [r, g, b] = parseColor(color) as unknown as [number, number, number], glow = (a: number) => new Float32Array([r, g, b, a])
    light.setShader(x.s.use(ck.Shader.MakeLinearGradient([at - band, 0], [at + band, 0], [glow(0), glow(0.35), glow(1), glow(0.35), glow(0)], [0, 0.3, 0.5, 0.7, 1], ck.TileMode.Decal)))
    light.setBlendMode(ck.BlendMode.Screen)
    turned(x.c, () => x.c.drawRect(ck.LTRBRect(at - band, -far, at + band, far), light))
  },
}
