import { allMoves, evaluateMoves, type GlyphState, layerMoves, letterTurns } from '../catalog/index.ts'
import { applyCommands, type Command } from '../document/commands.ts'
import { characters } from '../document/letters.ts'
import { allScenes, type Anim, type Ease, type Layer, lentLayers, type LetterKeys, type MoveUse, type Project, type Scene, sceneStart, type TextLayer } from '../document/schema.ts'
import { bodyTracks, pushedLetters } from './bodies.ts'
import { applyEase, isKeyed, mixColor, parseColor, valueAt } from './animate.ts'
import { in3D } from './camera.ts'
import type { Moment } from './layers.ts'
import { identity, inverse, type Mat, multiply } from './matrix.ts'
import { boxOf, chain, motionOf, ownTime, placeOf, turnOf, turnsOf } from './motion.ts'
import type { Engine } from './skia.ts'
import { layoutText } from './text.ts'

type Kind<T> = { mix(a: T, b: T, q: number): T; /** 1 is the largest difference that nobody sees. */ far(a: T, b: T): number; tidy(v: T): T }
const amount = (least: number, digits: number): Kind<number> => ({ mix: (a, b, q) => a + (b - a) * q, far: (a, b) => Math.abs(a - b) / least, tidy: (v) => Number(v.toFixed(digits)) + 0 })
const PLACE = amount(0.25, 2), TURN = amount(0.2, 2), SHARE = amount(0.003, 4), SOFT = amount(0.1, 2), WEIGHT = amount(2, 0)
const COLOR: Kind<string> = { mix: mixColor, far: (a, b) => { const [x, y] = [parseColor(a), parseColor(b)]; return Math.max(...x.map((v, i) => Math.abs(v - y[i]!))) * 127 }, tidy: (v) => v }
const RECT: Kind<number[]> = { mix: (a, b, q) => a.map((v, i) => v + (b[i]! - v) * q), far: (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i]!))) * 4, tidy: (v) => v.map((x) => Number(x.toFixed(2)) + 0) }
type Key<T> = { t: number; v: T; ease: Ease }

/**
 * The fewest keyframes that pass through all values. `breaks` are times at which something begins or ends, and `eases` the ways
 * in which it may go from one to the next. A single value comes back when nothing changes.
 */
function fit<T>(times: number[], values: T[], kind: Kind<T>, breaks: number[], eases: Ease[], steps = false): T | { keys: Key<T>[] } {
  const last = times.length - 1, tries: Ease[] = ['linear', ...eases], { far } = kind
  if (values.every((v) => far(v, values[0]!) <= 0.02)) return kind.tidy(values[last]!)
  const goes = (i: number, j: number): Ease | null => tries.find((ease) => {
    const span = times[j]! - times[i]!
    for (let k = i + 1; k < j; k++) if (far(kind.mix(values[i]!, values[j]!, applyEase(ease, (times[k]! - times[i]!) / span, span)), values[k]!) > 1) return false
    return true
  }) ?? null
  type Part = { i: number; j: number; ease: Ease }
  const split = (i: number, j: number): Part[] => {
    const ease = goes(i, j)
    if (ease) return [{ i, j, ease }]
    let worst = i + 1, most = -1
    for (let k = i + 1; k < j; k++) {
      const off = far(kind.mix(values[i]!, values[j]!, (times[k]! - times[i]!) / (times[j]! - times[i]!)), values[k]!)
      if (off > most) [worst, most] = [k, off]
    }
    return [...split(i, worst), ...split(worst, j)]
  }
  const cuts = [0, ...times.flatMap((t, i) => (i > 0 && i < last && breaks.some((b) => Math.abs(b - t) < 1e-4) ? [i] : [])), last]
  const parts: Part[] = []
  for (const part of cuts.slice(1).flatMap((j, n) => split(cuts[n]!, j))) {
    const before = parts.at(-1), ease = before && goes(before.i, part.j)
    if (before && ease) parts[parts.length - 1] = { i: before.i, j: part.j, ease }
    else parts.push(part)
  }
  // Before the first and after the last keyframe a value rests anyway.
  const rests = (x: Part) => far(values[x.i]!, values[x.j]!) <= 0.02
  while (parts.length > 1 && rests(parts[0]!)) parts.shift()
  while (parts.length > 1 && rests(parts.at(-1)!)) parts.pop()
  const jump = (x: Part) => steps && x.j === x.i + 1 && far(values[x.i]!, values[x.j]!) > 250
  // Never later than the frame it is for, or a jump would come one frame late.
  const when = (i: number) => Math.floor(times[i]! * 1e6) / 1e6
  const keys = parts.map((x) => ({ t: when(x.i), v: kind.tidy(values[x.i]!), ease: jump(x) ? 'hold' as const : x.ease }))
  return { keys: [...keys, { t: when(parts.at(-1)!.j), v: kind.tidy(values[parts.at(-1)!.j]!), ease: 'linear' }] }
}
const keyTimes = (v: unknown): number[] => (typeof v !== 'object' || v === null ? [] : isKeyed(v as Anim<number>) ? (v as { keys: Key<number>[] }).keys.map((k) => k.t) : Object.values(v).flatMap(keyTimes))
const keyEases = (v: unknown): Ease[] => (isKeyed(v as Anim<number>) ? (v as { keys: Key<number>[] }).keys.map((k) => k.ease) : [])
/** Every frame from one time to another, counted from the start of the layer, and the times that matter in between. */
function grid(p: Project, start: number, from: number, to: number, extra: number[]): number[] {
  const frames: number[] = [], close = (list: number[], t: number) => list.some((x) => Math.abs(x - t) <= 1e-4)
  for (let n = Math.ceil((from + start) * p.fps - 1e-6); n / p.fps - start < to; n++) frames.push(n / p.fps - start)
  const others: number[] = []
  // Where the two meet, the frame's own time counts: that is the moment that gets drawn.
  for (const t of [from, to, ...extra]) if (t >= from && t <= to && !close(others, t) && !close(frames, t)) others.push(t)
  return [...frames, ...others].sort((a, b) => a - b)
}

type Made = Command[] | { refused: string }
/** Commands that put keyframes in the place of a move and look the same, or why that cannot be done. */
export function convertMove(e: Engine, dir: string, p: Project, layer: string, move: string): Made {
  const scene = allScenes(p).find((s) => s.layers.some((l) => l.id === layer)) ?? fail(`no layer "${layer}"`), l = scene.layers.find((x) => x.id === layer)!
  const use = l.moves.find((x) => x.id === move) ?? fail(`no move "${move}" on layer "${layer}". Moves: ${l.moves.map((x) => x.id).join(', ') || 'none'}`)
  const loops = [l, ...scene.layers.filter((x) => x.parent === l.id)].find((x) => x.moves.some((m) => m.move === 'loop'))
  if (loops) return { refused: `"${loops.name || loops.id}" has a loop, which repeats keyframes. Remove the loop first` }
  if (allMoves.some((x) => x.id === use.move)) return l.type === 'text' ? letterKeys(e, dir, p, scene, l, use) : fail(`"${use.move}" is only for text`)
  if (!layerMoves.some((x) => x.id === use.move && x.for === 'layer')) fail(`there is no move "${use.move}" for layers`)
  return layerKeys(e, dir, p, scene, l, use)
}
function fail(message: string): never {
  throw new Error(message)
}

type Look = { x: number; y: number; scaleX: number; scaleY: number; rotation: number; skewX: number }
/** Place, turn, slant and size of a letter about its own middle. `near` is how it looked a moment ago, which settles what is left open. */
function apart(m: Mat, cx: number, cy: number, near: Look): Look {
  const [a, b, c, d] = [m[0]!, m[1]!, m[4]!, m[5]!], x = a * cx + b * cy + m[3]! - cx, y = c * cx + d * cy + m[7]! - cy
  let scaleX = Math.hypot(a, c), rotation = scaleX > 1e-4 ? (Math.atan2(c, a) * 180) / Math.PI : near.rotation
  // Mirrored both ways is the same as half a turn.
  const off = Math.abs(((((rotation - near.rotation) % 360) + 540) % 360) - 180)
  if (scaleX > 1e-4 && off > 90.001) (rotation += 180), (scaleX *= -1)
  rotation = near.rotation + ((((rotation - near.rotation + 180) % 360) + 360) % 360) - 180
  const r = (rotation * Math.PI) / 180, slant = Math.cos(r) * b + Math.sin(r) * d, scaleY = -Math.sin(r) * b + Math.cos(r) * d
  return { x, y, scaleX, scaleY, rotation, skewX: Math.abs(scaleY) > 1e-4 ? (Math.atan(-slant / scaleY) * 180) / Math.PI : near.skewX }
}

const NEW: Omit<LetterKeys, 'id'> = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, skewX: 0, opacity: 1, blur: 0, outline: 0, outlineWidth: 0, weight: null, color: null, clip: false }
function letterKeys(e: Engine, dir: string, p: Project, scene: Scene, l: TextLayer, use: MoveUse): Made {
  const others = l.moves.filter((x) => x !== use), phrase = (x: MoveUse) => allMoves.some((y) => y.id === x.move && y.phrase)
  if (phrase(use)) return { refused: `"${use.move}" changes the words themselves, which keyframes cannot do` }
  if (others.some(phrase)) return { refused: 'another move changes the words of this layer, and keyframes belong to single letters. Remove that move first' }
  const ownKeys = keyTimes(l.letters), start = sceneStart(p, scene.id) + l.start, at = (t: number) => layoutText(e, dir, p, l, t), turns = letterTurns(l, at(0), use, p.seed)
  const out = (use.params as { direction?: string }).direction === 'out', breaks = turns.flatMap((x) => (x ? [x.from, x.to] : []))
  const times = grid(p, start, Math.min(use.at, ...ownKeys), Math.max(use.at + use.duration, ...ownKeys), [...breaks, ...ownKeys])
  const shots = times.map((t) => {
    const layout = at(t), bars: Parameters<typeof evaluateMoves>[4] = []
    const alone = evaluateMoves({ ...l, moves: [use], letters: [] }, layout, t, p.seed, bars), rest = evaluateMoves({ ...l, moves: others, letters: [] }, layout, t, p.seed)
    return { layout, alone, rest, all: evaluateMoves(l, layout, t, p.seed), bars: bars.length }
  })
  const any = (test: (s: GlyphState) => boolean) => shots.some((x) => x.alone.some(test))
  if (shots.some((x) => x.bars)) return { refused: `"${use.move}" draws bars behind the words, and letters have no keyframes for that` }
  if (any((s) => s.show !== null)) return { refused: `"${use.move}" shows other characters, which keyframes cannot do` }
  if (any((s) => s.caret !== null || s.caretBefore !== null)) return { refused: 'a caret cannot be made of keyframes. Turn off "Show a caret" first' }
  if (l.fill.kind !== 'solid' && any((s) => s.tints.length > 0)) return { refused: 'the colour of this move lies over a gradient, and keyframes for one letter hold a single colour. Give the text one colour first' }
  const { fill } = l, back = out ? times.map((_, i) => i) : times.map((_, i) => times.length - 1 - i)

  const letters = characters(l.text).map((_, char): LetterKeys => {
    const old: LetterKeys = l.letters[char] ?? { id: free(l.letters, char), ...NEW }, i = shots[0]!.layout.glyphs.findIndex((g) => g.char === char)
    if (i < 0 || shots.some((x) => !x.layout.glyphs[i])) return old
    const was = <K extends keyof LetterKeys>(k: K, t: number) => valueAt(old[k] as Anim<number>, t), looks: Look[] = []
    // From the end at which the letter rests, so that whole turns are counted from there.
    const from = times[back[0]!]!
    let near: Look = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: was('rotation', from), skewX: was('skewX', from) }
    for (const n of back) {
      const { layout, rest, all } = shots[n]!, g = layout.glyphs[i]!, undo = rest[i]!.matrix ? inverse(rest[i]!.matrix!) : identity
      looks[n] = near = apart(multiply(undo ?? identity, all[i]!.matrix ?? identity), g.x + g.width / 2, layout.lines[g.line]!.baseline - layout.capHeight / 2, near)
    }
    const turn = turns[i], mine = turn ? [turn.from, turn.to] : [], next = { ...old } as Record<string, unknown>
    const set = <T extends number | string>(k: keyof LetterKeys, kind: Kind<T>, value: (n: number) => T, before: (n: number) => T | null) => {
      // What the move leaves alone stays exactly as it was.
      if (times.every((_, n) => { const b = before(n); return b !== null && kind.far(value(n), b) <= 0.02 })) return
      next[k] = fit(times, times.map((_, n) => value(n)), kind, [...mine, ...keyTimes(old[k])], [...(turn ? [turn.ease] : []), ...keyEases(old[k])], k === 'opacity')
    }
    const state = (n: number) => shots[n]!.alone[i]!
    for (const [k, kind] of [['x', PLACE], ['y', PLACE], ['scaleX', SHARE], ['scaleY', SHARE], ['rotation', TURN], ['skewX', TURN]] as const) set(k, kind, (n) => looks[n]![k], (n) => was(k, times[n]!))
    set('opacity', SHARE, (n) => state(n).opacity * was('opacity', times[n]!), (n) => was('opacity', times[n]!))
    set('blur', SOFT, (n) => Math.hypot(state(n).blur, was('blur', times[n]!)), (n) => was('blur', times[n]!))
    set('outline', SHARE, (n) => Math.max(state(n).outline, was('outline', times[n]!)), (n) => was('outline', times[n]!))
    next.outlineWidth = Math.max(old.outlineWidth, ...times.map((_, n) => (state(n).outline > 0 ? state(n).outlineWidth : 0)))
    if (times.some((_, n) => state(n).weight !== null)) set('weight', WEIGHT, (n) => state(n).weight ?? (old.weight === null ? valueAt(l.weight, times[n]!) : valueAt(old.weight, times[n]!)), () => null)
    if (fill.kind === 'solid' && times.some((_, n) => state(n).tints.length > 0)) {
      const base = (n: number) => valueAt(old.color ?? fill.color, times[n]!)
      set('color', COLOR, (n) => state(n).tints.reduce((c, x) => mixColor(c, x.to, x.amount), base(n)), () => null)
    }
    next.clip = old.clip || times.some((_, n) => state(n).clipToLine)
    return next as LetterKeys
  })
  return [{ op: 'setLayer', layer: l.id, set: { letters, moves: others } }]
}
const free = (list: LetterKeys[], n: number) => {
  let id = `c${n}`
  while (list.some((x) => x.id === id)) id += '-'
  return id
}

/** Falling and rising again, exactly. */
const FALLS: Ease[] = [{ bezier: [1 / 3, 0, 2 / 3, 1 / 3] }, { bezier: [1 / 3, 2 / 3, 2 / 3, 1] }]
/** Keyframes in the place of what physics does to a layer. When the others would fall differently without it, all of them get keyframes. */
export function convertBody(e: Engine, dir: string, p: Project, layer: string): Made {
  const scene = allScenes(p).find((s) => s.layers.some((l) => l.id === layer)) ?? fail(`no layer "${layer}"`), others = scene.layers.filter((l) => l.id !== layer && l.body?.type === 'loose')
  const alone = bodyKeys(e, dir, p, layer, others.length > 0)
  if (!others.length || !Array.isArray(alone)) return alone
  const tracks = (q: Project) => bodyTracks({ e, dir, p: q, scene: allScenes(q).find((s) => s.id === scene.id)!, t: 0 } as Moment), before = tracks(p), after = tracks(applyCommands(p, alone))
  const same = others.every((l) => (before.get(l.id) ?? []).every((a, i) => { const b = after.get(l.id)?.[i]; return b && a.x.every((_, n) => Math.abs(a.x[n]! - b.x[n]!) < 1 && Math.abs(a.y[n]! - b.y[n]!) < 1 && Math.abs(a.rotation[n]! - b.rotation[n]!) < 1) }))
  if (same) return alone
  const all = [layer, ...others.filter((l) => before.has(l.id)).map((l) => l.id)].map((id) => bodyKeys(e, dir, p, id, false))
  return all.find((x) => !Array.isArray(x)) ?? all.flatMap((x) => x as Command[])
}
/** `stays`: it goes on pushing the others, but nothing pushes it any more. */
function bodyKeys(e: Engine, dir: string, p: Project, layer: string, stays: boolean): Made {
  const scene = allScenes(p).find((s) => s.layers.some((l) => l.id === layer)) ?? fail(`no layer "${layer}"`), l = scene.layers.find((x) => x.id === layer)!, { physics } = scene
  if (l.body?.type !== 'loose' || !physics) fail(`physics does not move layer "${layer}"`)
  if (l.moves.some((x) => x.move === 'loop')) return { refused: `"${l.name || l.id}" has a loop, which repeats keyframes. Remove the loop first` }
  const moment = (t: number) => ({ e, dir, p, scene, t }) as Moment, all = chain(scene, l), from = Math.max(physics!.at, ...all.map((x) => x.start)) - l.start, to = Math.min(from + physics!.duration, l.end - l.start, scene.duration - l.start)
  const body = stays ? { ...l.body, type: 'fixed' as const, spring: 0 } : null
  const tidy = (keys: number[]) => grid(p, sceneStart(p, scene.id) + l.start, Math.min(from, ...keys), Math.max(to, from + 1 / p.fps), [from, ...keys.filter((t) => t <= from)])
  if (l.type === 'text' && l.body!.shape === 'letters') {
    if (l.moves.some((x) => allMoves.some((y) => y.id === x.move && y.phrase))) return { refused: 'a move changes the words of this layer, and keyframes belong to single letters. Remove that move first' }
    if (l.along) return { refused: 'these letters stand on a path, and keyframes for single letters count from there. Take the text off its path first' }
    const own = keyTimes(l.letters), times = tidy(own)
    const shots = times.map((t) => {
      const m = moment(l.start + t), layout = layoutText(e, dir, p, l, ownTime(m, l))
      return { layout, all: evaluateMoves(l, layout, t, p.seed), rest: evaluateMoves({ ...l, letters: [] }, layout, t, p.seed), pushed: pushedLetters(m, l, layout.glyphs.length) }
    })
    const letters = characters(l.text).map((_, char): LetterKeys => {
      const old: LetterKeys = l.letters[char] ?? { id: free(l.letters, char), ...NEW }, i = shots[0]!.layout.glyphs.findIndex((g) => g.char === char)
      if (i < 0) return old
      const was = (k: 'rotation' | 'skewX') => valueAt(old[k], times[0]!)
      let near: Look = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: was('rotation'), skewX: was('skewX') }
      const looks = shots.map(({ layout, all, rest, pushed }) => {
        const g = layout.glyphs[i]!, undo = rest[i]!.matrix ? inverse(rest[i]!.matrix!) : identity
        return (near = apart(multiply(undo ?? identity, pushed?.[i] ?? identity, all[i]!.matrix ?? identity), g.x + g.width / 2, layout.lines[g.line]!.baseline - layout.capHeight / 2, near))
      })
      const next = { ...old } as Record<string, unknown>
      for (const [k, kind] of [['x', PLACE], ['y', PLACE], ['scaleX', SHARE], ['scaleY', SHARE], ['rotation', TURN], ['skewX', TURN]] as const) next[k] = fit(times, looks.map((x) => x[k]), kind, [from, ...keyTimes(old[k])], [...FALLS, ...keyEases(old[k])])
      return next as LetterKeys
    })
    return [{ op: 'setLayer', layer: l.id, set: { letters, body } }]
  }
  const { x, y, rotation } = l.transform, times = tidy(keyTimes([x, y, rotation])), at = { x: [] as number[], y: [] as number[], rotation: [] as number[] }
  let before = 0
  for (const [n, t] of times.entries()) {
    const m = moment(l.start + t), s = motionOf(m, l), place = placeOf(m, l), own = turnOf(m, l), flip = (v: Mat) => (Math.atan2(v[4]!, v[0]!) * 180) / Math.PI
    // How far physics turned it, on top of how its own settings turn it.
    let turn = valueAt(rotation, ownTime(m, l)) + (flip(place) - flip(own))
    turn = n ? before + ((((turn - before + 180) % 360) + 360) % 360) - 180 : turn
    before = turn
    if (Math.abs(place[0]! * place[5]! - place[1]! * place[4]! - (own[0]! * own[5]! - own[1]! * own[4]!)) > 0.02 * Math.abs(own[0]! * own[5]! - own[1]! * own[4]!) + 1e-6 || Math.abs(Math.hypot(place[0]!, place[4]!) - Math.hypot(own[0]!, own[4]!)) > 0.02)
      return { refused: `the group of "${l.name || l.id}" is stretched, so what turns in it changes its shape, and there are no keyframes for that. Take the layer out of the group first` }
    at.x.push(place[3]! - s.x), at.y.push(place[7]! - s.y), at.rotation.push(turn)
  }
  const make = (k: 'x' | 'y' | 'rotation', kind: Kind<number>) => fit(times, at[k], kind, [from, ...keyTimes(l.transform[k])], [...FALLS, ...keyEases(l.transform[k])])
  return [{ op: 'setLayer', layer: l.id, set: { transform: { x: make('x', PLACE), y: make('y', PLACE), rotation: make('rotation', TURN) }, body } }]
}

const FAR = 100_000
const rect = ([a, b, c, d]: number[]) => `M${a} ${b}H${c}V${d}H${a}Z`
function layerKeys(e: Engine, dir: string, p: Project, scene: Scene, owner: Layer, use: MoveUse): Made {
  const without: Scene = { ...scene, layers: scene.layers.map((x) => (x === owner ? { ...x, moves: x.moves.filter((m) => m !== use) } as Layer : x)) }
  const moment = (s: Scene, t: number) => ({ e, dir, p, scene: s, t }) as Moment, sets = new Map<string, Record<string, unknown>>([[owner.id, { moves: owner.moves.filter((m) => m !== use) }]])
  const lent = lentLayers(scene.layers)
  for (const l of scene.layers) {
    if (l !== owner && (l.parent !== owner.id || lent.has(l.id))) continue
    const turn = turnsOf(moment(scene, l.start), l).find((x) => x.use === use && x.owner === owner)
    if (!turn) continue
    const { params, move } = turn, from = turn.from - l.start, breaks = [from, from + turn.each * (move.share ?? 1), from + turn.each], own = keyTimes(l.transform)
    const ease: Ease | null = turn.ease, last = from + turn.each + (move.after?.(params) ?? 0)
    const times = grid(p, sceneStart(p, scene.id) + l.start, Math.min(from, ...own), Math.max(last, ...own), [...breaks, ...own])
    const shots = times.map((t) => ({ all: motionOf(moment(scene, l.start + t), l), rest: motionOf(moment(without, l.start + t), without.layers.find((x) => x.id === l.id)!) }))
    if (!in3D(chain(scene, l)) && shots.some(({ all: a, rest: b }) => a.rotateX !== b.rotateX || a.rotateY !== b.rotateY)) return { refused: `keyframes that turn a layer in space need it to be a 3D layer. Make "${l.name || l.id}" 3D first` }

    const set: Record<string, unknown> = sets.get(l.id) ?? {}, transform: Record<string, unknown> = {}
    const make = <T>(kind: Kind<T>, value: (n: number) => T, given: unknown = null, steps = false) => fit(times, times.map((_, n) => value(n)), kind, [...breaks, ...keyTimes(given)], [...(ease ? [ease] : []), ...keyEases(given)], steps)
    const was = (k: keyof Layer['transform'], n: number) => valueAt(l.transform[k], times[n]!)
    for (const [k, kind] of [['x', PLACE], ['y', PLACE], ['rotation', TURN], ['rotateX', TURN], ['rotateY', TURN]] as const)
      if (shots.some(({ all, rest }) => Math.abs(all[k] - rest[k]) > 1e-6)) transform[k] = make(kind, (n) => was(k, n) + shots[n]!.all[k] - shots[n]!.rest[k], l.transform[k])
    for (const k of ['scaleX', 'scaleY', 'opacity'] as const)
      if (shots.some(({ all, rest }) => Math.abs(all[k] - rest[k]) > 1e-6)) transform[k] = make(SHARE, (n) => was(k, n) * (shots[n]!.rest[k] ? shots[n]!.all[k] / shots[n]!.rest[k] : 1), l.transform[k], k === 'opacity')
    if (Object.keys(transform).length) set.transform = transform

    const soft = (n: number) => Math.sqrt(Math.max(0, shots[n]!.all.blur ** 2 - shots[n]!.rest.blur ** 2))
    if (times.some((_, n) => soft(n) > 0.05)) set.effects = [...l.effects, { id: spare(l.effects, 'blur'), effect: 'blur', params: { amount: make(SOFT, soft) } }]

    if (shots.some(({ all, rest }) => all.trimStart !== rest.trimStart || all.trimEnd !== rest.trimEnd)) {
      if (l.type !== 'shape' || l.fill) return { refused: `"${use.move}" lets the fill come up along with the line, and there are no keyframes for that. Take the fill off first` }
      const drawn = (part: number, n: number) => { const [a, b] = [valueAt(l.trimStart, times[n]!), valueAt(l.trimEnd, times[n]!)]; return a + (b - a) * part }
      set.trimStart = make(SHARE, (n) => drawn(shots[n]!.all.trimStart, n), l.trimStart)
      set.trimEnd = make(SHARE, (n) => drawn(shots[n]!.all.trimEnd, n), l.trimEnd)
    }

    const cut = shots.map(({ all, rest }) => all.clip.map((v, i) => (v === rest.clip[i] ? (i < 2 ? 0 : 1) : v))), moves = [0, 1, 2, 3].map((i) => cut.some((x) => x[i] !== (i < 2 ? 0 : 1)))
    if (moves.some(Boolean)) {
      const edges = make(RECT, (n) => {
        const m = moment(scene, l.start + times[n]!), all = boxOf(m, l), [x0, y0, x1, y1] = l.type === 'group' ? all : [0, 0, all[2] - all[0], all[3] - all[1]], [a, b, c, d] = cut[n]! as [number, number, number, number]
        return [moves[0] ? x0 + (x1 - x0) * a : -FAR, moves[1] ? y0 + (y1 - y0) * b : -FAR, moves[2] ? x0 + (x1 - x0) * c : FAR, moves[3] ? y0 + (y1 - y0) * d : FAR]
      })
      const keyed = isKeyed(edges as unknown as Anim<number>) ? (edges as unknown as { keys: Key<number[]>[] }).keys : null
      const keys: Key<string>[] = keyed ? keyed.map((k) => ({ ...k, v: rect(k.v) })) : [{ t: times[0]!, v: rect(edges as number[]), ease: 'linear' }], open = rect([-FAR, -FAR, FAR, FAR]), full = (x: number[]) => x.join() === '0,0,1,1'
      // Once all of it shows, whatever reaches beyond its box shows as well, such as a shadow.
      if (full(cut.at(-1)!)) {
        const end = keys.at(-1)!, { t } = end
        ;[end.t, end.ease] = [t - 0.001, 'hold']
        keys.push({ t, v: open, ease: 'linear' })
      }
      if (full(cut[0]!)) (keys[0]!.v = open), (keys[0]!.ease = 'hold'), keys.splice(1, 0, { t: keys[0]!.t + 0.001, v: rect(keyed ? keyed[0]!.v : (edges as number[])), ease: keyed?.[0]!.ease ?? 'linear' })
      set.masks = [...l.masks, { id: spare(l.masks, 'wipe'), path: { keys }, mode: l.masks.length ? 'intersect' : 'add' }]
    }
    sets.set(l.id, set)
  }
  // A cursor that has become a path clicks nothing by itself any more, so what it pressed gets the press as its own.
  const turn = turnsOf(moment(scene, owner.start), owner).find((x) => x.use === use && x.owner === owner), hit = turn?.move.touches?.(turn.params, use.duration), target = hit && scene.layers.find((x) => x.id === hit.layer)
  if (hit && target) {
    const at = owner.start + use.at + hit.at
    if (at >= owner.start && at < owner.end) sets.set(target.id, { ...sets.get(target.id), moves: [...((sets.get(target.id)?.moves as MoveUse[] | undefined) ?? target.moves), { id: spare(target.moves, 'press'), move: 'press', at: Math.round((at - target.start) * 1e6) / 1e6, duration: 1, params: {} }] })
  }
  return [...sets].map(([layer, set]) => ({ op: 'setLayer', layer, set }))
}
const spare = (list: { id: string }[], like: string) => {
  let id = like
  for (let n = 2; list.some((x) => x.id === id); n++) id = `${like}-${n}`
  return id
}
