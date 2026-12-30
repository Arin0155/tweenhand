import { allTransitions } from '../../src/catalog/index.ts'
import { applyCommands } from '../../src/document/commands.ts'
import { parseProject, type Project, projectDuration, sceneStart } from '../../src/document/schema.ts'
import { parseColor, valueAt } from '../../src/engine/animate.ts'
import { brokenUses } from '../../src/engine/broken.ts'
import { renderFrame, scenesAt } from '../../src/engine/render.ts'
import { box, FONT, matchReference, maxDiff, pixel, testEngine } from '../helpers/image.ts'

const e = await testEngine(), W = 480, H = 200
const k = (t: number, v: number) => ({ t, v, ease: 'linear' })
const solid = (color: string) => ({ kind: 'solid', color })
const make = (scenes: { id: string; layers?: object[]; [more: string]: unknown }[]) => parseProject({ version: 2, name: 'T', width: W, height: H, fps: 30, fonts: { Arimo: FONT }, scenes: scenes.map((s) => ({ ...s, layers: (s.layers ?? []).map((l) => ({ name: 'L', ...l })) })) })
const p = make([
  { id: 's1', duration: 2, background: solid('#203060'), layers: [box('#ffffff', { id: 'a', width: 60, height: 60, transform: { x: { keys: [k(0, 0), k(2.5, 200)] } } })] },
  { id: 's2', duration: 2, background: solid('#e8e0d0'), layers: [box('#cc3322', { id: 'b', width: 160, height: 80 })] },
])
const withTransition = (q: Project, scene: string, transition: object) => applyCommands(q, [{ op: 'setScene', scene, set: { transition } }])
const draw = (q: Project, t: number, o = {}) => renderFrame(e, '', q, t, o)
const at = (id: string, progress: number, params: object = {}) => withTransition(p, 's1', { type: id, duration: 1, ease: 'linear', params: { ...params } })
const only = (id: string) => ({ ...p, scenes: p.scenes.filter((s) => s.id === id) })

test('a transition changes no times', () => {
  const q = withTransition(p, 's1', { type: 'push', duration: 0.6 })
  expect([projectDuration(q), sceneStart(q, 's2')]).toEqual([projectDuration(p), sceneStart(p, 's2')])
})
test('it runs from 0.3 s before the cut to 0.3 s after, and is half done at the cut', () => {
  const q = withTransition(p, 's1', { type: 'push', duration: 0.6 })
  expect(scenesAt(q, 1.69)!.next).toBeUndefined()
  expect(scenesAt(q, 2)).toMatchObject({ scene: { id: 's1' }, t: 2, next: { scene: { id: 's2' }, t: 0, progress: expect.closeTo(0.5, 5) } })
  expect(scenesAt(q, 1.8)!.next).toMatchObject({ t: expect.closeTo(-0.2, 9) })
  expect(scenesAt(q, 2.31)).toMatchObject({ scene: { id: 's2' }, t: expect.closeTo(0.31, 9) })
  expect(scenesAt(q, 2.31)!.next).toBeUndefined()
  expect(scenesAt(p, 2)!.next).toBeUndefined()
})
test('it is never longer than its scenes, and the last scene has nothing to go to', () => {
  const s = (id: string) => ({ id, duration: 1, transition: { type: 'push', duration: 3 } }), q = make([s('a'), s('b'), s('c')])
  const on = (t: number) => scenesAt(q, t)!, times = Array.from({ length: 300 }, (_, i) => i / 100)
  expect(on(0.4).next).toBeUndefined()
  for (const t of times) for (const x of [on(t), on(t).next]) if (x) expect(x.t).toBeGreaterThanOrEqual(-0.5 - 1e-9), expect(x.t).toBeLessThanOrEqual(1.5 + 1e-9)
  expect(on(2.9).next).toBeUndefined()
})
test('both scenes go on moving during it', () => {
  const q = withTransition(p, 's1', { type: 'blur', duration: 1, params: { amount: 0 } })
  const right = (t: number) => { const f = draw(q, t); let x = W - 1; while (x > 0 && pixel(f, W, x, 40 + H / 2 - 42)[0]! < pixel(f, W, W - 1, 98)[0]! + 20) x--; return x }
  expect(right(2.1)).toBeGreaterThan(right(1.9) + 5)
})
test('there is a transition for each kind of cut', () => expect(allTransitions.map((x) => x.id)).toEqual(expect.arrayContaining(['push', 'maskWipe', 'zoomThrough', 'blur', 'lightSweep', 'matchMove'])))
test.each(allTransitions.map((x) => x.id))('%s begins as the first scene and ends as the second', (id) => {
  const q = at(id, 0), tiny = 1e-5
  expect(maxDiff(draw(q, 1.5 + tiny), draw(p, 1.5 + tiny))).toBeLessThanOrEqual(1)
  expect(maxDiff(draw(q, 2.5 - tiny), draw(p, 2.5 - tiny))).toBeLessThanOrEqual(1)
})
test.each(allTransitions.map((x) => x.id))('%s matches its reference images', (id) => {
  const q = withTransition(p, 's1', { type: id, duration: 1, ease: 'linear', params: {}, pairs: id === 'matchMove' ? [{ from: 'a', to: 'b' }] : [] })
  for (const pct of [25, 50, 75]) matchReference(e, `transition-${id}-${pct}`, draw(q, 1.5 + pct / 100), W, H)
})
test.each([['left', [1, 0]], ['right', [-1, 0]], ['up', [0, 1]], ['down', [0, -1]]] as const)('push to the %s brings the next scene from the other side', (to, [dx, dy]) => {
  const f = draw(at('push', 0.5, { to }), 2), px = (x: number, y: number) => pixel(f, W, Math.round(x), Math.round(y)).slice(0, 3)
  // Off to the side, clear of the boxes in both scenes.
  const [ox, oy] = dx ? [0, 90] : [200, 0]
  expect(px(W / 2 + dx * 230 + ox, H / 2 + dy * 95 + oy)).toEqual([232, 224, 208])
  expect(px(W / 2 - dx * 230 - ox, H / 2 - dy * 95 + oy)).toEqual([32, 48, 96])
})
test.each([{ shape: 'line', feather: 80 }, { shape: 'circle', feather: 60 }, { shape: 'path', path: 'M50 0L61 35L98 35L68 57L79 91L50 70L21 91L32 57L2 35L39 35Z' }, { shape: 'path', path: 'nope' }])('a wipe reaches every corner: %j', (params) => {
  const q = at('maskWipe', 0, params)
  expect(maxDiff(draw(q, 1.50001), draw(p, 1.50001))).toBeLessThanOrEqual(2)
  expect(maxDiff(draw(q, 2.49999), draw(p, 2.49999))).toBeLessThanOrEqual(2)
  expect(maxDiff(draw(q, 2), draw(p, 2))).toBeGreaterThan(50)
})

const pairs = [{ from: 'one', to: 'two' }], square = (id: string, x: number, size: number, color: string, more: object = {}) => box(color, { id, width: size, height: size, transform: { x }, ...more })
const match = (one: object, two: object, more: object = {}, use: object = {}) => make([
  { id: 's1', duration: 1, layers: [one], transition: { type: 'matchMove', duration: 1, ease: 'linear', pairs, ...use }, ...more }, { id: 's2', duration: 1, layers: [two] }])
/** Left, top, right, bottom of what is not black, and the colour in its middle. */
const found = (q: Project, t: number) => {
  const f = draw(q, t), xs: number[] = [], ys: number[] = []
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (Math.max(...pixel(f, W, x, y).slice(0, 3)) > 20) xs.push(x), ys.push(y)
  const b = [Math.min(...xs), Math.min(...ys), Math.max(...xs) + 1, Math.max(...ys) + 1], [r, g, bl] = pixel(f, W, Math.round((b[0]! + b[2]!) / 2), Math.round((b[1]! + b[3]!) / 2))
  return { box: b.map((v, i) => v - (i % 2 ? H : W) / 2), color: [r, g, bl] }
}
const near = (all: number[], by = 1) => all.map((v) => expect.closeTo(v, by > 1 ? -1 : 0))
test('a match move carries one layer into the other', () => {
  const q = match(square('one', -100, 40, '#0000ff'), square('two', 100, 120, '#ff0000'))
  const { box: b, color } = found(q, 1)
  expect(b).toEqual(near([-40, -40, 40, 40]))
  const half = parseColor(valueAt({ keys: [k(0, '#0000ff' as never), k(1, '#ff0000' as never)] } as never, 0.5) as string)
  color.forEach((v, i) => expect(Math.abs(v! - half[i]! * 255)).toBeLessThanOrEqual(1))
})
test('scales, parents and radius count too', () => {
  const small = match(square('one', -100, 20, '#ffffff', { radius: 10, transform: { x: -100, scaleX: 2, scaleY: 2 } }), square('two', 100, 120, '#ffffff'))
  expect(found(small, 1).box).toEqual(near([-40, -40, 40, 40]))
  const q = make([{ id: 's1', duration: 1, transition: { type: 'matchMove', duration: 1, ease: 'linear', pairs }, layers: [{ type: 'group', id: 'g', transform: { x: -50 } }, square('one', -50, 40, '#ffffff', { parent: 'g' })] }, { id: 's2', duration: 1, layers: [square('two', 100, 120, '#ffffff')] }])
  expect(found(q, 1).box).toEqual(near([-40, -40, 40, 40]))
})
test('a group becomes a picture of another kind inside one place', () => {
  const q = make([{ id: 's1', duration: 1, transition: { type: 'matchMove', duration: 1, ease: 'linear', pairs }, layers: [{ type: 'group', id: 'one', transform: { x: -100 } }, square('in', 0, 40, '#ffffff', { parent: 'one' })] }, { id: 's2', duration: 1, layers: [square('two', 100, 120, '#ffffff', { radius: 4 })] }])
  expect(found(q, 1).box).toEqual(near([-40, -40, 40, 40]))
  expect(found(q, 0.51).box).toEqual(near([-120, -20, -80, 20], 5))
})
test('words that stay the same grow without a dissolve', () => {
  const words = (id: string, size: number) => ({ type: 'text', id, text: 'Ship', font: 'Arimo', size }), q = match(words('one', 40), words('two', 120)), lone = make([{ id: 'x', duration: 1, layers: [words('one', 80)] }])
  const a = found(q, 1), b = found(lone, 0.5)
  a.box.forEach((v, i) => expect(Math.abs(v - b.box[i]!)).toBeLessThanOrEqual(2))
})
test('a match move whose layer is gone falls back to its "rest"', () => {
  const q = withTransition(p, 's1', { type: 'matchMove', duration: 1, pairs: [{ from: 'a', to: 'gone' }] })
  expect(maxDiff(draw(q, 2), draw(withTransition(p, 's1', { type: 'matchMove', duration: 1 }), 2))).toBe(0)
  expect(brokenUses(e, '', q)).toEqual([expect.objectContaining({ layer: null, problem: expect.stringMatching(/s1.*gone/) })])
})
test('an unknown transition is a cut, with a warning, and so is a wrong setting', () => {
  const q = withTransition(p, 's1', { type: 'nope' }), r = withTransition(p, 's1', { type: 'push', params: { gap: 'wide' } })
  for (const x of [q, r]) expect(maxDiff(draw(x, 1.9), draw(p, 1.9))).toBe(0)
  expect(brokenUses(e, '', q)[0]!.problem).toMatch(/nope.*push/s)
  expect(brokenUses(e, '', r)[0]!.problem).toMatch(/gap/)
})
test('another type begins with its own settings', () => {
  const q = withTransition(withTransition(p, 's1', { type: 'push', duration: 0.8, params: { gap: 10 } }), 's1', { type: 'blur' })
  expect(q.scenes[0]!.transition).toMatchObject({ type: 'blur', duration: 0.8, params: {} })
  expect(withTransition(withTransition(p, 's1', { type: 'push', params: { gap: 10 } }), 's1', { type: 'push', duration: 1 }).scenes[0]!.transition!.params).toEqual({ gap: 10 })
})
test.each(['push', 'zoomThrough', 'matchMove'])('motion blur works inside %s', (type) => {
  const q = withTransition(p, 's1', { type, duration: 0.6, pairs: type === 'matchMove' ? [{ from: 'a', to: 'b' }] : [] }), blurred = draw(q, 1.95, { blurSamples: 8 })
  // Zoom through already has a blur of its own, so there the shutter adds less.
  expect(maxDiff(blurred, draw(q, 1.95))).toBeGreaterThan(5)
  expect(maxDiff(blurred, draw(q, 1.95, { blurSamples: 8 }))).toBe(0)
})
