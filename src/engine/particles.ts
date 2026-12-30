import type { Canvas, Image } from 'canvaskit-wasm'
import { assetPath } from '../document/paths.ts'
import type { ParticleLayer } from '../document/schema.ts'
import { parseColor, seeded, valueAt } from './animate.ts'
import type { Moment } from './layers.ts'
import { type Engine, withScope } from './skia.ts'

/** `x` and `y` count from the top left of the start area, `angle` is where it is heading, `tilt` how it is turned, and `pace` its speed in pixels a second. */
export type Speck = { x: number; y: number; angle: number; size: number; tilt: number; color: number; opacity: number; pace: number }

const TURN = 2 * Math.PI, DEG = 180 / Math.PI
/** Chance for one speck, quickly: thousands of them are asked for in every frame. */
function dice(seed: number, n: number) {
  let s = Math.imul(seed ^ Math.imul(n | 0, 0x9e3779b1), 0x85ebca6b)
  return () => {
    s = (s + 0x6d2b79f5) | 0
    let v = Math.imul(s ^ (s >>> 15), 1 | s)
    v = (v + Math.imul(v ^ (v >>> 7), 61 | v)) ^ v
    return ((v ^ (v >>> 14)) >>> 0) / 2 ** 32
  }
}

/** Everything that is in the air `t` seconds into the layer. Each speck follows from its number and its age alone. */
export function specks(l: ParticleLayer, t: number, seed: number): Speck[] {
  const own = Math.floor(seeded(seed, l.seed ?? l.id, 'particles') * 2 ** 32), now = t + l.from, stream = l.mode === 'stream', out: Speck[] = []
  if (l.amount <= 0) return out
  const first = stream ? Math.max(l.warm ? -Infinity : 0, Math.floor((now - l.life) * l.amount)) : 0, last = stream ? Math.floor(now * l.amount) : l.amount - 1
  const w = valueAt(l.width, t), h = valueAt(l.height, t), k = l.drag, gone = (a: number) => (k > 1e-3 ? (1 - Math.exp(-k * a)) / k : a)
  for (let i = first; i <= last; i++) {
    const r = dice(own, i), age = stream ? now - (i + r()) / l.amount : (r(), now), life = l.life * (1 - l.lifeSpread * r())
    const x0 = r() * w, y0 = r() * h, speed = l.speed * (1 + l.speedSpread * (2 * r() - 1)), way = (l.angle + l.spread * (r() - 0.5)) / DEG, big = 1 + l.sizeSpread * (2 * r() - 1)
    const color = Math.floor(r() * l.colors.length), turn = r(), side = r() < 0.5 ? -1 : 1, spun = 0.5 + r(), a = r() * TURN, b = r() * TURN, c = r() * TURN, d = r() * TURN
    if (age < 0 || age >= life) continue
    const far = gone(age), left = Math.exp(-k * age), fall = k > 1e-3 ? (age - far) / k : (age * age) / 2, f = TURN / l.driftTime
    // Two slow swings that do not fit each other look like chance. They grow from nothing, so that a speck starts in its place.
    const sway = (p: number, q: number) => (Math.sin(f * age + p) - Math.sin(p) + 0.6 * (Math.sin(1.7 * f * age + q) - Math.sin(q))) / 1.6
    const vx = Math.cos(way) * speed * left, vy = Math.sin(way) * speed * left + l.gravity * far, part = age / life
    const opacity = Math.min(1, l.opacityIn > 0 ? part / l.opacityIn : 1, l.opacityOut > 0 ? (1 - part) / l.opacityOut : 1)
    out.push({
      x: x0 + Math.cos(way) * speed * far + l.drift * sway(a, b), y: y0 + Math.sin(way) * speed * far + l.gravity * fall + l.drift * 0.5 * sway(c, d),
      angle: Math.atan2(vy, vx) * DEG, pace: Math.hypot(vx, vy), size: Math.max(0, l.size + (l.sizeEnd - l.size) * part) * big, tilt: l.spin ? turn * 360 + side * spun * l.spin * age : 0, color, opacity,
    })
  }
  return out
}

/** How many ways a piece of confetti is caught while it turns over. */
const FLIPS = 16
const sheets = new WeakMap<Engine, Map<string, Image>>()
/** The shapes in white, to be coloured when they are drawn. Confetti is a row of pieces, each turned over a little further. */
function sheet(e: Engine, shape: 'dot' | 'ring' | 'square' | 'confetti', px: number): Image {
  let mine = sheets.get(e)
  if (!mine) sheets.set(e, (mine = new Map()))
  const key = `${shape} ${px}`, old = mine.get(key)
  if (old) return old
  const { ck } = e, count = shape === 'confetti' ? FLIPS : 1
  const made = withScope((s) => {
    const plain = s.use(e.withSurface(px * count, px, (surface, c) => {
      const paint = s.use(new ck.Paint()), mid = px / 2, r = mid - 1.5
      paint.setAntiAlias(true)
      paint.setColor(ck.WHITE)
      if (shape === 'dot') c.drawCircle(mid, mid, r, paint)
      else if (shape === 'square') c.drawRect(ck.LTRBRect(1.5, 1.5, px - 1.5, px - 1.5), paint)
      else if (shape === 'ring') {
        paint.setAlphaf(0.14)
        c.drawCircle(mid, mid, r, paint)
        paint.setStyle(ck.PaintStyle.Stroke)
        paint.setStrokeCap(ck.StrokeCap.Round)
        paint.setStrokeWidth(px * 0.035)
        paint.setAlphaf(0.75)
        c.drawCircle(mid, mid, r - px * 0.02, paint)
        paint.setStrokeWidth(px * 0.06)
        paint.setAlphaf(0.95)
        c.drawArc(ck.LTRBRect(mid - r * 0.72, mid - r * 0.72, mid + r * 0.72, mid + r * 0.72), 195, 50, false, paint)
      } else for (let i = 0; i < FLIPS; i++) {
        const flat = Math.cos((i / FLIPS) * TURN), hw = r * 0.55, hh = Math.max(px * 0.03, r * Math.abs(flat)), light = 0.72 + 0.28 * Math.max(0, flat)
        paint.setColor(ck.Color4f(light, light, light, 1))
        c.drawRect(ck.LTRBRect(px * i + mid - hw, mid - hh, px * i + mid + hw, mid + hh), paint)
      }
      return surface.makeImageSnapshot()
    }))
    return plain.makeCopyWithDefaultMipmaps()
  })
  mine.set(key, made)
  return made
}

export function drawParticles(m: Moment, c: Canvas, l: ParticleLayer, t: number): void {
  const { ck, s } = m, all = specks(l, t, m.p.seed).filter((x) => x.size > 0.01 && x.opacity > 0.002)
  if (!all.length) return
  const colors = l.colors.map((x) => parseColor(x) as unknown as [number, number, number, number]), paint = s.use(new ck.Paint())
  paint.setAntiAlias(true)
  if (l.shape === 'streak') {
    paint.setStyle(ck.PaintStyle.Stroke)
    paint.setStrokeCap(ck.StrokeCap.Round)
    for (const x of all) {
      const [r, g, b, a] = colors[x.color]!, long = Math.max(x.size, x.pace * 0.05), way = x.angle / DEG
      paint.setColor(ck.Color4f(r, g, b, a * x.opacity))
      paint.setStrokeWidth(x.size)
      c.drawLine(x.x - Math.cos(way) * long, x.y - Math.sin(way) * long, x.x, x.y, paint)
    }
    return
  }
  const file = l.shape === 'image' && l.asset ? assetPath(m.dir, l.asset) : null, picture = file && m.e.image(file)
  // As large as the largest one is on screen, so that nothing is drawn from too small a picture.
  const on = c.getTotalMatrix(), shown = (Math.max(...all.map((x) => x.size)) * Math.hypot(on[0]!, on[3]!)) / Math.max(0.01, Math.abs(on[8]!)), px = shown > 200 ? 512 : shown > 50 ? 256 : 64
  const shape = l.shape === 'image' ? 'dot' : l.shape, image = picture ? s.use(picture.makeCopyWithDefaultMipmaps()) : sheet(m.e, shape, picture ? 64 : px)
  const [w, h] = picture ? [picture.width(), picture.height()] : [px, px], n = all.length, from = new Float32Array(n * 4), to = new Float32Array(n * 4), tint = new Uint32Array(n), cut = picture ? 0 : 1.5
  all.forEach((x, i) => {
    const [r, g, b, a] = picture ? [1, 1, 1, 1] : colors[x.color]!, flips = shape === 'confetti' && !picture, column = flips ? ((Math.floor((x.tilt * 2.3) / (360 / FLIPS)) % FLIPS) + FLIPS) % FLIPS : 0
    from.set([column * w, 0, (column + 1) * w, h], i * 4)
    const k = x.size / (Math.max(w, h) - 2 * cut), turn = x.tilt / DEG, cos = Math.cos(turn) * k, sin = Math.sin(turn) * k
    to.set([cos, sin, x.x - (cos * w - sin * h) / 2, x.y - (sin * w + cos * h) / 2], i * 4)
    tint[i] = ((Math.round(a * x.opacity * 255) << 24) | (Math.round(r * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(b * 255)) >>> 0
  })
  c.drawAtlas(image, from, to, paint, ck.BlendMode.Modulate, tint, { filter: ck.FilterMode.Linear, mipmap: ck.MipmapMode.Nearest })
}
