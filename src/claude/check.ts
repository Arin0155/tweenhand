import { allMoves, allTransitions, evaluateMoves, findMove, layerMoves } from '../catalog/index.ts'
import { assetPath } from '../document/paths.ts'
import { allLayers, allScenes, lentLayers, projectDuration, sceneStart, type Layer, type Project, type Scene, type TextLayer } from '../document/schema.ts'
import { valueAt } from '../engine/animate.ts'
import { brokenUses } from '../engine/broken.ts'
import { loadProjectEffects } from '../engine/effects.ts'
import { active, chain, frameSize, layerBox, renderFrame } from '../engine/render.ts'
import type { Moment } from '../engine/layers.ts'
import { motionOf, ownTime } from '../engine/motion.ts'
import type { Mat } from '../engine/matrix.ts'
import type { Engine } from '../engine/skia.ts'
import { alongPath, type TextLayout, layoutText } from '../engine/text.ts'

export type Finding = { rule: string; level: 'error' | 'warning' | 'note'; layer: string | null; time: number; problem: string; suggestion: string }
const STEP = 0.1
/** Share of a text's letters a viewer could read at this moment. */
function readable(l: TextLayer, layout: TextLayout, t: number, seed: number, places: (Mat | null)[] | null): number {
  if (!layout.glyphs.length) return 0
  const near = layout.size * 0.5
  const ok = evaluateMoves(l, layout, t, seed).filter((s, i) => {
    if ((places && !places[i]) || (s.show !== null && s.show !== '') || s.opacity < 0.5 || s.blur > layout.size * 0.12) return false
    if (!s.matrix) return true
    const g = layout.glyphs[i]!, x = g.x + g.width / 2, y = g.y - layout.capHeight / 2, m = s.matrix
    return Math.hypot(m[0]! * x + m[1]! * y + m[3]! - x, m[4]! * x + m[5]! * y + m[7]! - y) < near
  })
  return ok.length / layout.glyphs.length
}
/** How much of a layer can be seen, by its opacity and by what moves hide, blur or have not yet uncovered. */
function shown(m: Moment, l: Layer): number {
  return chain(m.scene, l).filter((x) => x === l || x.type === 'group').reduce((o, x) => {
    const s = motionOf(m, x), [a, b, c, d] = s.clip
    return s.blur > m.p.width * 0.004 || c - a < 0.95 || d - b < 0.95 ? 0 : o * valueAt(x.transform.opacity, ownTime(m, x)) * s.opacity
  }, 1)
}

/** Cards of a stack cover each other on purpose until they are spread. */
const stacked = (scene: Scene, l: Layer, t: number) => chain(scene, l).some((x) => x.moves.some((m) => m.move === 'cardStack' && m.params.direction !== 'out' && t < x.start + m.at + m.duration))
/** True while the camera is at, or on its way to, a detail that this layer is no part of. */
function leftOut(scene: Scene, l: Layer, t: number): boolean {
  const last = scene.camera.moves.filter((m) => m.move === 'zoomTo' && t >= m.at).sort((a, b) => a.at - b.at).at(-1)
  return last !== undefined && !(last.params.back && t >= last.at + last.duration) && (last.params.back === true || !chain(scene, l).some((x) => x.id === last.params.to))
}

type Seen = { l: TextLayer; scene: Scene; offset: number; layout: TextLayout; words: number; read: number; rest: Map<number, [number, number, number, number]> }

/** Follows every text layer through its scene: how long it can be read, and where it stands while at rest. */
function watchText(e: Engine, dir: string, p: Project): Seen[] {
  const out: Seen[] = []
  for (const scene of allScenes(p)) {
    const mattes = lentLayers(scene.layers), offset = sceneStart(p, scene.id)
    for (const l of scene.layers) {
      if (l.type !== 'text' || mattes.has(l.id)) continue
      const layout = layoutText(e, dir, p, l, 0)
      const seen: Seen = { l, scene, offset, layout, words: new Set(layout.glyphs.map((g) => g.word)).size, read: 0, rest: new Map() }
      for (let n = 0; n * STEP < scene.duration; n++) {
        const t = (n + 0.5) * STEP
        if (t >= scene.duration || !chain(scene, l).every((x) => active(x, t)) || shown({ e, dir, p, scene, t } as Moment, l) < 0.5 || stacked(scene, l, t)) continue
        const layout = layoutText(e, dir, p, l, t - l.start), share = readable(l, layout, t - l.start, p.seed, alongPath(e, layout, l, t - l.start, null))
        const a = layerBox(e, dir, p, scene, l, t), b = layerBox(e, dir, p, scene, l, t + STEP / 2)
        const inside = a !== null && Math.abs(a[0] + a[2]) < p.width && Math.abs(a[1] + a[3]) < p.height
        if (inside) seen.read += share * STEP
        // Drifting slowly still counts as rest; flying through does not.
        if (share > 0.9 && a && b && Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) < (p.width * 0.15 * STEP) / 2) seen.rest.set(n, a)
      }
      out.push(seen)
    }
  }
  return out
}

const luminance = (px: Uint8Array, i: number) => {
  const lin = (v: number) => (v <= 10 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
  return 0.2126 * lin(px[i]!) + 0.7152 * lin(px[i + 1]!) + 0.0722 * lin(px[i + 2]!)
}
/** Contrast that three quarters of the text's pixels reach against what is behind them. Null when it cannot be measured. */
function contrastOf(e: Engine, dir: string, p: Project, s: Seen, t: number): number | null {
  const { l } = s
  if (l.fill.kind === 'solid' && String(valueAt(l.fill.color, t - l.start)).length === 9 && parseInt(String(valueAt(l.fill.color, t - l.start)).slice(7), 16) < 128) return null
  // Its groups are drawn with it; any other layer that it hangs on is only a place.
  const mine = new Set(chain(s.scene, l).filter((x) => x.type === 'group').map((x) => x.id))
  // `alone` leaves only this scene on black; otherwise what lies over and under it counts as well.
  const draw = (change: (x: Layer) => Layer, alone = false) => {
    const its = (x: Scene): Scene => (x === s.scene ? { ...x, layers: x.layers.map(change) } : alone ? { ...x, layers: [] } : x)
    const scenes = p.scenes.map((x) => ({ ...its(x), transition: null, ...(alone && { background: { kind: 'solid' as const, color: '#000000' } }) }))
    return renderFrame(e, dir, { ...p, scenes, overlay: its(p.overlay) }, s.offset + t, { scale: Math.min(1, 960 / p.width) })
  }
  const hide = (x: Layer): Layer => ({ ...x, transform: { ...x.transform, opacity: 0 } })
  const where = draw((x) => (x.id === l.id ? { ...l, effects: [], blend: 'normal', fill: { kind: 'solid', color: '#ffffff' }, transform: { ...l.transform, opacity: 1 } } : mine.has(x.id) ? { ...x, effects: [], blend: 'normal' } as Layer : hide(x)), true)
  // Copies of the same words, and light shown through them, belong to the text rather than to what is behind it.
  const copy = (x?: Layer): boolean => x?.type === 'text' && x.text === l.text
  const shown = draw((x) => x), behind = draw((x) => (copy(x) || (x.matte && copy(s.scene.layers.find((y) => y.id === x.matte!.layer))) ? hide(x) : x))
  const ratios: number[] = []
  for (let i = 0; i < where.length; i += 4) {
    if (where[i]! < 250) continue
    const a = luminance(shown, i), b = luminance(behind, i)
    ratios.push((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05))
  }
  return ratios.length < 20 ? null : ratios.sort((a, b) => a - b)[Math.floor(ratios.length / 4)]!
}

/** Every time at which something in here has a keyframe. */
function keyTimes(v: unknown, out: number[] = []): number[] {
  if (Array.isArray(v)) for (const x of v) keyTimes(x, out)
  else if (typeof v === 'object' && v !== null)
    for (const [k, x] of Object.entries(v)) if (k === 'keys' && Array.isArray(x)) out.push(...x.map((y: { t: number }) => y.t))
    else keyTimes(x, out)
  return out
}
/** Every time, in project seconds, at which something begins, ends, lands or changes its way. */
function eventsOf(p: Project): number[] {
  return [
    ...[...(p.audio.music ? [p.audio.music] : []), ...p.audio.sounds].map((s) => s.at),
    ...allScenes(p).flatMap((s) => {
      const at = sceneStart(p, s.id), uses = (list: Layer['moves'], start: number) => list.flatMap((m) => [start + m.at, start + m.at + m.duration, ...(m.move === 'cursor' ? [start + m.at + m.duration * 0.8] : [])])
      return [0, s.duration, ...uses(s.camera.moves, 0), ...keyTimes(s.camera), ...keyTimes(s.background), ...(s.physics ? [s.physics.at, ...s.physics.bursts.map((b) => b.at)] : []),
        ...s.layers.filter((l) => !l.hidden).flatMap((l) => [l.start, l.end, ...uses(l.moves, l.start), ...l.effects.flatMap((x) => (x.at === undefined ? [] : [l.start + x.at])), ...keyTimes(l).map((t) => l.start + t)])].map((t) => at + t)
    }),
  ]
}
/** What can be told from the times and numbers alone. `sounds` holds the length of each sound file. */
function timings(e: Engine, dir: string, p: Project, sounds: Map<string, number>): Finding[] {
  const out: Finding[] = [], end = projectDuration(p), s1 = (n: number) => `${n.toFixed(1)} s`
  for (const [i, s] of p.scenes.entries()) {
    const use = s.transition, next = p.scenes[i + 1], most = next && Math.min(s.duration, next.duration)
    if (use && most && use.duration > most && allTransitions.some((x) => x.id === use.type)) out.push({ rule: 'transition', level: 'warning', layer: null, time: sceneStart(p, s.id) + s.duration, problem: `the ${use.type} after scene "${s.id}" is set to ${s1(use.duration)}, but one of its scenes lasts only ${s1(most)}, so it is cut to that and the scene never stands still`, suggestion: 'make it shorter, about 0.4 to 0.8 s, or the scene longer' })
  }
  for (const s of allScenes(p)) {
    const at = sceneStart(p, s.id)
    let specks = 0
    for (const l of s.layers) {
      if (l.hidden) continue
      const length = l.end - l.start
      for (const m of l.moves) {
        const move = findMove(m.move), way = move?.params.find((x) => x.name === 'direction')
        // A wave has no arrival, and what leaves may be cut off by the end.
        if (way && m.move !== 'wave' && (m.params.direction ?? way.default) === 'in' && m.at + m.duration > length + 0.05) out.push({ rule: 'entrance', level: 'warning', layer: l.id, time: at + l.start + m.at, problem: `"${m.move}" on "${l.id}" ends at ${s1(m.at + m.duration)} of the layer, which is gone after ${s1(length)}, so it never arrives`, suggestion: 'let the layer last longer, or make the move earlier or shorter' })
      }
      if (l.type === 'particles') specks += l.mode === 'burst' ? l.amount : l.amount * Math.min(l.life, length)
      if (l.type === 'recording') {
        let film = null
        try {
          film = e.files.frames(assetPath(dir, l.asset), p.fps)
        } catch {}
        const plays = film && (film.count / p.fps - l.from) / l.speed
        if (plays !== null && plays < length - 0.1) out.push({ rule: 'recording', level: 'note', layer: l.id, time: at + l.start + Math.max(0, plays), problem: `the recording "${l.id}" ends ${s1(length - plays)} before its layer and shows its last picture from then on`, suggestion: 'play it slower, begin earlier in the file, or end the layer with it' })
      }
    }
    if (specks > 3000) out.push({ rule: 'specks', level: 'warning', layer: s.layers.find((l) => l.type === 'particles')!.id, time: at, problem: `scene "${s.id}" can have ${Math.round(specks)} specks at a time, and the preview gets slow above 3000`, suggestion: 'use fewer and larger ones, or let them live shorter' })
  }
  for (const s of p.audio.sounds) {
    const length = Math.min(s.duration ?? Infinity, (sounds.get(s.asset) ?? 0) - s.from), name = s.name || s.id
    if (s.at >= end) out.push({ rule: 'soundEnd', level: 'warning', layer: null, time: end, problem: `sound "${name}" begins at ${s1(s.at)}, but the video ends at ${s1(end)}`, suggestion: 'move it earlier or take it out' })
    else if (s.at + length > end + 0.1) out.push({ rule: 'soundEnd', level: 'note', layer: null, time: s.at, problem: `sound "${name}" is cut off by the end of the video ${s1(s.at + length - end)} early`, suggestion: 'begin it earlier, or give it a fade out' })
  }
  const events = p.markers.length ? eventsOf(p) : []
  for (const m of p.markers) if (!events.some((t) => Math.abs(t - m.t) <= 0.1 + 1e-6)) out.push({ rule: 'marker', level: 'note', layer: null, time: m.t, problem: `nothing begins, lands or ends within 0.1 s of ${m.name ? `marker "${m.name}"` : 'the marker'}`, suggestion: 'put a move, a cut or a keyframe on it' })
  return out
}

export function reviewProject(e: Engine, dir: string, p: Project, sounds: Map<string, number> = new Map()): Finding[] {
  const out: Finding[] = []
  if (!p.scenes.length) return [{ rule: 'empty', level: 'error', layer: null, time: 0, problem: 'the project has no scenes', suggestion: 'add one with addScene' }]
  const startOf = (id: string | null) => {
    const scene = allScenes(p).find((s) => s.layers.some((l) => l.id === id))
    return scene ? sceneStart(p, scene.id) + scene.layers.find((l) => l.id === id)!.start : 0
  }
  for (const b of brokenUses(e, dir, p)) out.push({ ...b, level: 'error', time: startOf(b.layer) })
  for (const x of loadProjectEffects(e, dir).errors) out.push({ rule: 'effect', level: 'error', layer: null, time: 0, problem: `custom effect "${x.id}" cannot run: ${x.message}`, suggestion: 'write it again with write_effect' })

  for (const l of allLayers(p)) {
    const made = l.type === 'shape' && l.shape === 'path' ? e.ck.Path.MakeFromSVGString(valueAt(l.path, 0)) : null
    if (l.type !== 'shape' || !made) continue
    const [x0, y0, x1, y1] = made.computeTightBounds() as unknown as [number, number, number, number], w = valueAt(l.width, 0), h = valueAt(l.height, 0)
    made.delete()
    if (x0 < -1 || y0 < -1 || x1 > w + 1 || y1 > h + 1)
      out.push({ rule: 'path', level: 'warning', layer: l.id, time: startOf(l.id), problem: `the path of "${l.id}" runs from ${Math.round(x0)}, ${Math.round(y0)} to ${Math.round(x1)}, ${Math.round(y1)}, but its box is ${w} x ${h} from 0, 0, so its anchor and gradients sit in the wrong place`, suggestion: `start the path at 0, 0 and set width ${Math.ceil(x1 - Math.min(0, x0))} and height ${Math.ceil(y1 - Math.min(0, y0))}` })
  }

  const texts = watchText(e, dir, p), [hw, hh] = [p.width / 2, p.height / 2], slack = p.width * 0.002
  // The same words carried on in another layer or across a cut are read as one.
  const reading = new Map<string, Seen[]>()
  for (const s of texts) if (s.words) reading.set(s.l.text, [...(reading.get(s.l.text) ?? []), s])
  for (const [text, group] of reading) {
    const s = group[0]!, read = group.reduce((n, x) => n + x.read, 0), need = Math.max(0.8, s.words * 0.3)
    if (read < need - STEP / 2) out.push({ rule: 'reading', level: 'warning', layer: s.l.id, time: s.offset + s.l.start, problem: `"${text}" can be read for ${read.toFixed(1)} s; ${s.words} words need about ${need.toFixed(1)} s`, suggestion: 'hold it longer, bring it in faster, or use fewer words' })
  }
  for (const s of texts) {
    // Once the camera has moved on, text that is wholly out of view is simply gone. Text never in view is a mistake.
    const view = [...s.rest].filter(([, [l, t, r, b]]) => l < hw && r > -hw && t < hh && b > -hh)
    const off = (view.length ? view : [...s.rest]).find(([n, [l, t, r, b]]) => !leftOut(s.scene, s.l, (n + 0.5) * STEP) && (l < -hw - slack || r > hw + slack || t < -hh - slack || b > hh + slack))
    if (off) out.push({ rule: 'frame', level: 'warning', layer: s.l.id, time: s.offset + off[0] * STEP, problem: `"${s.l.text}" is outside the frame, or partly, while at rest (box ${off[1].map(Math.round).join(', ')}; the frame is ±${hw} by ±${hh})`, suggestion: 'make it smaller, move it, or break the line' })
    const times = view.map(([n]) => n), mid = times[Math.floor(times.length / 2)]
    if (mid !== undefined) {
      const c = contrastOf(e, dir, p, s, (mid + 0.5) * STEP)
      if (c !== null && c < 3) out.push({ rule: 'contrast', level: 'warning', layer: s.l.id, time: s.offset + mid * STEP, problem: `"${s.l.text}" has a contrast of ${c.toFixed(1)}:1 against what is behind it`, suggestion: 'aim for 3:1 or more: change its colour or calm the background' })
    }
  }
  const area = ([l, t, r, b]: number[]) => Math.max(0, r! - l!) * Math.max(0, b! - t!)
  texts.forEach((a, i) => {
    for (const b of texts.slice(i + 1)) {
      // Two scenes never show together, but the layers across all scenes show with every one of them.
      if ((a.scene !== b.scene && b.scene !== p.overlay) || a.l.text === b.l.text) continue
      const later = Math.round((a.offset - b.offset) / STEP), hit = [...a.rest].find(([n, x]) => {
        const y = b.rest.get(n + later)
        return y && area([Math.max(x[0], y[0]), Math.max(x[1], y[1]), Math.min(x[2], y[2]), Math.min(x[3], y[3])]) > 0.2 * Math.min(area(x), area(y))
      })
      if (hit) out.push({ rule: 'overlap', level: 'warning', layer: b.l.id, time: a.offset + hit[0] * STEP, problem: `"${a.l.text}" and "${b.l.text}" cover each other while both are at rest`, suggestion: 'move one, or let the first leave before the second arrives' })
    }
  })
  out.push(...timings(e, dir, p, sounds), ...standstills(e, dir, p))

  const withText = texts.map((s) => s.l)
  if (withText.length >= 4)
    for (const m of [...allMoves, ...layerMoves]) {
      const users = withText.filter((l) => l.moves.some((x) => x.move === m.id))
      if (users.length > withText.length * 0.4) out.push({ rule: 'repetition', level: 'note', layer: users[0]!.id, time: startOf(users[0]!.id), problem: `${users.length} of ${withText.length} text layers use "${m.id}"`, suggestion: 'keep it for one idea and give the others their own entrance' })
    }
  const rank = { error: 0, warning: 1, note: 2 }
  return out.sort((a, b) => rank[a.level] - rank[b.level] || a.time - b.time)
}

function standstills(e: Engine, dir: string, p: Project): Finding[] {
  const LOOK = 0.25, LIMIT = 1.5, end = projectDuration(p), scale = Math.min(1, 240 / p.width), [w, h] = frameSize(p, scale)
  // Grain always changes, but nobody reads it as movement.
  const plain = (s: Scene): Scene => ({ ...s, layers: s.layers.map((l) => ({ ...l, effects: l.effects.filter((x) => x.effect !== 'grain') })) }), calm: Project = { ...p, scenes: p.scenes.map(plain), overlay: plain(p.overlay) }
  const out: Finding[] = []
  let from = 0, first = renderFrame(e, dir, calm, 0, { scale })
  const close = (t: number) => {
    if (t - from > LIMIT) out.push({ rule: 'stillness', level: 'note', layer: null, time: from, problem: `nothing visibly changes from ${from.toFixed(2)} to ${t.toFixed(2)} s`, suggestion: 'add a slow camera move or drift, or cut sooner' })
  }
  for (let t = LOOK; t < end; t += LOOK) {
    const now = renderFrame(e, dir, calm, t, { scale })
    let same = true
    for (let i = 0; same && i < w * h * 4; i++) same = Math.abs(now[i]! - first[i]!) <= 8
    if (same) continue
    close(t)
    from = t
    first = now
  }
  close(end)
  return out
}
