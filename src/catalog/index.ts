import { characters } from '../document/letters.ts'
import type { Ease, LetterKeys, MoveUse, TextLayer } from '../document/schema.ts'
import { applyEase, seeded, valueAt } from '../engine/animate.ts'
import { type Mat, identity, multiply, rotate, scale, translate } from '../engine/matrix.ts'
import type { Box, Track } from '../engine/physics.ts'
import type { Glyph, TextLayout } from '../engine/text.ts'
import { allEffects } from './effects/index.ts'
import { layerMoves } from './layer-moves/index.ts'
import { animator } from './moves/animator.ts'
import { blurIn } from './moves/blurIn.ts'
import { colorShift } from './moves/colorShift.ts'
import { counter } from './moves/counter.ts'
import { explode } from './moves/explode.ts'
import { highlightSweep } from './moves/highlightSweep.ts'
import { lineReveal } from './moves/lineReveal.ts'
import { outlineToFill } from './moves/outlineToFill.ts'
import { physicsDrop } from './moves/physicsDrop.ts'
import { scalePunch } from './moves/scalePunch.ts'
import { scramble } from './moves/scramble.ts'
import { trackingExpand } from './moves/trackingExpand.ts'
import { typewriter } from './moves/typewriter.ts'
import { typing } from './moves/typing.ts'
import { wave } from './moves/wave.ts'
import { weightShift } from './moves/weightShift.ts'
import { wordCascade } from './moves/wordCascade.ts'
import { wordSwap } from './moves/wordSwap.ts'
import { allTransitions } from './transitions/index.ts'
import { EASES, withDefaults } from './params.ts'
import type { Effect, Highlight, LayerMove, Move, Param, UnitState } from './types.ts'

export { allTransitions, EASES, layerMoves, withDefaults }

const COMMON: Param[] = [
  { name: 'unit', label: 'Animate by', type: 'choice', default: 'char', choices: ['char', 'word', 'line'] },
  { name: 'order', label: 'Order', type: 'choice', default: 'forward', choices: ['forward', 'backward', 'center', 'edges', 'random'] },
  { name: 'overlap', label: 'Overlap (0 one by one, 1 together)', type: 'number', default: 0.8, min: 0, max: 1 },
  { name: 'direction', label: 'Direction', type: 'choice', default: 'in', choices: ['in', 'out'] },
  { name: 'ease', label: 'Easing: auto, a name, or a curve', type: 'ease', default: 'auto' },
  { name: 'words', label: 'Only these words, such as "2" or "1,3-4". Empty for all', type: 'text', default: '' },
]

export const allMoves: Move[] = [
  lineReveal, wordCascade, blurIn, trackingExpand, scalePunch, typewriter, typing, highlightSweep, colorShift, outlineToFill, wave, weightShift, explode, physicsDrop, animator, counter, scramble, wordSwap,
].map((m) => ({ ...m, params: [...m.params, ...COMMON.filter((c) => !(c.name in (m.fixed ?? {}))).map((c) => ({ ...c, default: m.defaults?.[c.name as 'unit'] ?? c.default }))] }))

export function getMove(id: string): Move {
  const m = allMoves.find((x) => x.id === id)
  if (!m) throw new Error(`no move "${id}". Moves: ${allMoves.map((x) => x.id).join(', ')}`)
  return m
}

/** Moves for letters come from `getMove`; this finds those for layers and the camera as well. */
export const findMove = (id: string): Move | LayerMove | undefined => allMoves.find((x) => x.id === id) ?? layerMoves.find((x) => x.id === id)

export type CatalogEntry = { kind: 'move' | 'effect' | 'transition' | 'layer'; id: string; name: string; description: string; tags: string[]; params: Param[] }
export const entries = (effects: Effect[] = allEffects): CatalogEntry[] => [
  ...allMoves.map((x) => ({ kind: 'move' as const, x })), ...layerMoves.map((x) => ({ kind: 'move' as const, x })), ...effects.map((x) => ({ kind: 'effect' as const, x })), ...allTransitions.map((x) => ({ kind: 'transition' as const, x })),
].map(({ kind, x: { id, name, description, tags, params } }) => ({ kind, id, name, description, tags, params }))

export function searchCatalog(query: string, list = entries()): CatalogEntry[] {
  const want = query.toLowerCase().split(/\W+/).filter(Boolean)
  const score = (c: CatalogEntry) => want.reduce((s, w) => s + (c.id.toLowerCase().includes(w) || c.name.toLowerCase().includes(w) ? 3 : 0) + (c.tags.some((t) => t.includes(w)) ? 2 : 0) + (c.description.toLowerCase().includes(w) ? 1 : 0), 0)
  return list.map((c) => [score(c), c] as const).filter(([s]) => s > 0 || !want.length).sort((a, b) => b[0] - a[0]).map(([, c]) => c)
}

export type GlyphState = Omit<UnitState, 'x' | 'y' | 'scale' | 'rotation' | 'skewX' | 'pivot' | 'color' | 'tracking'> & { matrix: Mat | null
  /** Colours to mix in, one after the other. */
  tints: { to: string; amount: number }[]
  /** Where the middle of `show` goes. */
  showAt: number }
export type Bar = Highlight & { x: number; width: number; top: number; bottom: number }

type Staying = { amount: number; at: number; out: boolean }
/**
 * Colours and bars stay after their move, so later moves build on them, in order of time.
 * A move out takes back what came in before it; with nothing to take back, its own look was there from the start.
 */
function settle<T extends Staying>(all: T[], touches: (a: T, b: T) => boolean): T[] {
  const kept: T[] = []
  for (const x of all.sort((a, b) => a.at - b.at)) {
    const before = x.out ? kept.filter((k) => touches(k, x)) : []
    for (const k of before) k.amount = Math.min(k.amount, x.amount)
    if (!before.length) kept.push({ ...x })
  }
  return kept.filter((x) => x.amount > 0)
}

export function ranks(order: string, count: number, random: (i: number) => number): { rank: number[]; steps: number } {
  const all = Array.from({ length: count }, (_, i) => i), mid = (count - 1) / 2
  let rank = all
  if (order === 'backward') rank = all.map((i) => count - 1 - i)
  if (order === 'center') rank = all.map((i) => Math.floor(Math.abs(i - mid)))
  if (order === 'edges') rank = all.map((i) => Math.floor(mid) - Math.floor(Math.abs(i - mid)))
  if (order === 'random') {
    const sorted = [...all].sort((a, b) => random(a) - random(b))
    rank = all.map((i) => sorted.indexOf(i))
  }
  return { rank, steps: Math.max(0, ...rank) }
}

/** Settings with their defaults, and the ones that the move does not let anyone change. */
const settingsOf = (move: Move, use: MoveUse): Record<string, any> => ({ ...withDefaults(move.params, use.params), ...move.fixed })

const easeOf = (params: Record<string, any>): Ease => (params.ease === 'auto' ? EASES[params.direction === 'out' ? 'accelerate' : 'glide']! : typeof params.ease === 'string' ? EASES[params.ease]! : params.ease)

export function chosen(words: string, word: number): boolean {
  if (!words.trim()) return true
  return words.split(',').some((part) => {
    const [a, b = a] = part.split('-').map(Number)
    return a !== undefined && word + 1 >= a && word + 1 <= b!
  })
}

const prepared = new WeakMap<TextLayout, Map<string, Track[]>>()
function tracksFor(move: Move, layout: TextLayout, boxes: Box[], use: MoveUse, params: object, seed: number, layer: string): Track[] | undefined {
  if (!move.prepare) return undefined
  let known = prepared.get(layout)
  if (!known) prepared.set(layout, (known = new Map()))
  const key = JSON.stringify([use.move, use.duration, params, seed, layer, use.id])
  let made = known.get(key)
  if (!made) known.set(key, (made = move.prepare({ boxes, floor: layout.lines.at(-1)!.baseline, seconds: use.duration, params, random: (i, k) => seeded(seed, layer, use.id, k, i) })))
  return made
}
function inkBox(glyphs: Glyph[]): Box {
  const l = Math.min(...glyphs.map((g) => g.x + g.ink[0])), r = Math.max(...glyphs.map((g) => g.x + g.ink[2]))
  const t = Math.min(...glyphs.map((g) => g.y + g.ink[1])), b = Math.max(...glyphs.map((g) => g.y + g.ink[3]))
  return { cx: (l + r) / 2, cy: (t + b) / 2, hw: (r - l) / 2, hh: (b - t) / 2 }
}

/** Which letters go together in a move, and when each of these units has its turn, in seconds from the move's start. */
function turns(l: TextLayer, layout: TextLayout, use: MoveUse, params: Record<string, any>, seed: number) {
  const picked = layout.glyphs.map((g, i) => ({ g, i })).filter(({ g }) => chosen(params.words, g.word)), keys = [...new Set(picked.map(({ g }) => g[params.unit as 'char']))]
  const { rank, steps } = ranks(params.order, keys.length, (i) => seeded(seed, use.seed ?? l.id, use.id, 'order', i))
  const each = use.duration / (1 + steps * (1 - params.overlap)), gap = each * (1 - params.overlap)
  return { each, units: keys.map((key, i) => ({ glyphs: picked.filter(({ g }) => g[params.unit as 'char'] === key), from: rank[i]! * gap })) }
}
export type Swap = { before: string; after: string; mix: number; style: string }
/** The words that a text shows `t` seconds into its layer, or how it goes from some words to others. */
export function wordsAt(l: TextLayer, t: number): string | Swap {
  let text = l.text
  for (const use of l.moves.toSorted((a, b) => a.at - b.at)) {
    const move = allMoves.find((x) => x.id === use.move)
    if (!move?.phrase) continue
    let params: Record<string, any>
    try {
      params = settingsOf(move, use)
    } catch {
      continue // `check` reports it
    }
    // The first to the last of the chosen words go together.
    const all = [...text.matchAll(/\S+/g)], own = all.filter((_, i) => chosen(params.words, i)), from = own[0]?.index, to = own.at(-1) && own.at(-1)!.index + own.at(-1)![0].length
    const now = from === undefined ? null : move.phrase({ text: text.slice(from, to), time: t - use.at, duration: use.duration, params })
    if (!now) continue
    const whole = (words: string) => text.slice(0, from) + words + text.slice(to)
    if (now.mix > 0 && now.mix < 1) return { before: whole(now.before), after: whole(now.after), mix: applyEase(params.ease === 'auto' ? EASES.smooth! : typeof params.ease === 'string' ? EASES[params.ease]! : params.ease, now.mix, 1), style: params.style }
    text = whole(now.mix ? now.after : now.before)
  }
  return text
}
/** When each letter, word or line of a move starts and ends, in seconds from the move's start. */
export function unitTimes(l: TextLayer, layout: TextLayout, use: MoveUse, seed: number): { text: string; from: number; to: number }[] {
  const move = allMoves.find((x) => x.id === use.move), all = characters(l.text)
  if (!move) return []
  const { each, units } = turns(l, layout, use, settingsOf(move, use), seed)
  return units.map(({ glyphs, from }) => ({
    text: glyphs.map(({ g }, i) => (i && glyphs[i - 1]!.g.char === g.char ? '' : `${i && glyphs[i - 1]!.g.word !== g.word ? ' ' : ''}${all[g.char] ?? ''}`)).join(''), from, to: from + each,
  }))
}

/** For each letter when its turn in a move begins and ends, in seconds from the layer's start, and how it goes. Null when the move leaves it alone. */
export function letterTurns(l: TextLayer, layout: TextLayout, use: MoveUse, seed: number): ({ from: number; to: number; ease: Ease } | null)[] {
  const params = settingsOf(getMove(use.move), use), { each, units } = turns(l, layout, use, params, seed), out: ({ from: number; to: number; ease: Ease } | null)[] = layout.glyphs.map(() => null)
  for (const { glyphs, from } of units) for (const { i } of glyphs) out[i] = { from: use.at + from, to: use.at + from + each, ease: easeOf(params) }
  return out
}

/** How a letter's own keyframes move it about its own middle. Null when they leave it where it is. */
function letterMatrix(k: LetterKeys, g: Glyph, layout: TextLayout, t: number): Mat | null {
  const [x, y, scaleX, scaleY, rotation, slant] = [k.x, k.y, k.scaleX, k.scaleY, k.rotation, k.skewX].map((v) => valueAt(v, t)) as [number, number, number, number, number, number]
  if (!x && !y && !rotation && !slant && scaleX === 1 && scaleY === 1) return null
  const cx = g.x + g.width / 2, cy = layout.lines[g.line]!.baseline - layout.capHeight / 2, skew: Mat = [...identity]
  skew[1] = -Math.tan((slant * Math.PI) / 180)
  return multiply(translate(cx + x, cy + y), rotate('z', rotation), skew, scale(scaleX, scaleY), translate(-cx, -cy))
}

/** What every glyph looks like at `t` seconds into its layer, with all moves combined. `own` is the time that its keyframes are at. */
export function evaluateMoves(l: TextLayer, layout: TextLayout, t: number, seed: number, bars: Bar[] = [], own = t): GlyphState[] {
  const states: GlyphState[] = layout.glyphs.map((g) => {
    const o: GlyphState = { matrix: null, opacity: 1, blur: 0, weight: null, tints: [], outline: 0, outlineWidth: 0, highlight: null, clipToLine: false, caret: null, caretBefore: null, show: null, showAt: 0 }
    const k = l.letters[g.char]
    return k ? { ...o, matrix: letterMatrix(k, g, layout, own), opacity: valueAt(k.opacity, own), blur: valueAt(k.blur, own), weight: k.weight === null ? null : valueAt(k.weight, own), outline: valueAt(k.outline, own), outlineWidth: k.outlineWidth, clipToLine: k.clip } : o
  })
  const tints: (Staying & { to: string })[][] = states.map(() => []), sweeps: (Staying & Bar & { glyphs: [number, number] })[] = [], room = states.map(() => 0), chars = characters(l.text)
  for (const use of l.moves) {
    let move: Move, params: Record<string, any>
    try {
      move = getMove(use.move)
      params = settingsOf(move, use)
    } catch {
      continue // for the layer as a whole, or a mistake: `check` reports it, and a bad move must not stop the frame
    }
    const { each, units } = turns(l, layout, use, params, seed), who = use.seed ?? l.id
    const time = t - use.at, out = params.direction === 'out'
    const ease = easeOf(params)

    const boxes = move.prepare ? units.map((u) => inkBox(u.glyphs.map((x) => x.g))) : []
    const tracks = tracksFor(move, layout, boxes, use, params, seed, who)
    units.forEach(({ glyphs: mine, from }, index) => {
      const passed = (time - from) / each
      const raw = applyEase(ease, passed > 1 - 1e-6 ? 1 : passed, each)
      const first = mine[0]!.g, line = layout.lines[first.line]!
      const x = Math.min(...mine.map(({ g }) => g.x)), width = Math.max(...mine.map(({ g }) => g.x + g.width)) - x
      const s = move.evaluate({
        index, char: chars.slice(first.char, mine.at(-1)!.g.char + 1).join(''), chars, at: first.char, text: l.text, count: units.length, progress: out ? 1 - raw : raw, overall: Math.min(1, Math.max(0, time / use.duration)), time, duration: use.duration, layout,
        track: tracks?.[index], pivot: { x: boxes[index]?.cx ?? 0, y: boxes[index]?.cy ?? 0 },
        box: { x, width }, line, weight: valueAt(l.weight, own), params, random: (k) => seeded(seed, who, use.id, k, index), chance: (k) => seeded(seed, who, use.id, k),
      })
      const cx = s.pivot?.x ?? x + width / 2, cy = s.pivot?.y ?? line.baseline - layout.capHeight / 2
      const still = !s.x && !s.y && !s.rotation && !s.skewX && (s.scale ?? 1) === 1
      const skew: Mat = [...identity]
      skew[1] = -Math.tan(((s.skewX ?? 0) * Math.PI) / 180)
      const matrix = still ? null : multiply(translate(cx + (s.x ?? 0), cy + (s.y ?? 0)), rotate('z', s.rotation ?? 0), skew, scale(s.scale ?? 1, s.scale ?? 1), translate(-cx, -cy))
      if (s.highlight) sweeps.push({ ...s.highlight, at: use.at, out, x, width, top: line.baseline - layout.capHeight, bottom: line.baseline, glyphs: [mine[0]!.i, mine.at(-1)!.i] })
      room[mine.at(-1)!.i]! += s.tracking ?? 0
      mine.forEach(({ i }, n) => {
        const o = states[i]!
        if (matrix) o.matrix = o.matrix ? multiply(matrix, o.matrix) : matrix
        o.opacity *= s.opacity ?? 1
        o.blur = Math.hypot(o.blur, s.blur ?? 0)
        o.weight = s.weight ?? o.weight
        if (s.color) tints[i]!.push({ ...s.color, at: use.at, out: out && !s.color.passing })
        if (s.show != null) [o.show, o.showAt] = [n ? '' : s.show, x + width / 2]
        if ((s.outline ?? 0) > o.outline) [o.outline, o.outlineWidth] = [s.outline!, s.outlineWidth ?? 2]
        o.clipToLine ||= s.clipToLine ?? false
        if (n === 0) o.caretBefore = s.caretBefore ?? o.caretBefore
        if (n === mine.length - 1) o.caret = s.caret ?? o.caret
      })
    })
  }
  if (room.some((v) => v)) for (const row of layout.lines.keys()) {
    const line = states.flatMap((_, i) => (layout.glyphs[i]!.line === row ? [i] : [])), push = line.map((_, n) => line.slice(0, n).reduce((sum, i) => sum + room[i]!, 0))
    line.forEach((i, n) => {
      const by = push[n]! - push.at(-1)! * { left: 0, center: 0.5, right: 1 }[l.align]
      states[i]!.matrix = multiply(translate(by, 0), states[i]!.matrix ?? identity)
      for (const b of sweeps) if (b.glyphs[0] === i) [b.x, b.width] = [b.x + by, b.width + push[line.indexOf(b.glyphs[1])]! - push[n]!]
    })
  }
  states.forEach((o, i) => {
    const color = l.letters[layout.glyphs[i]!.char]?.color ?? null
    o.tints = [...(color === null ? [] : [{ to: valueAt(color, own), amount: 1 }]), ...settle(tints[i]!, () => true)]
  })
  bars.push(...settle(sweeps, (a, b) => a.bottom === b.bottom && a.x < b.x + b.width && b.x < a.x + a.width))
  return states
}
