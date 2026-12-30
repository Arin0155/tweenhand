import { allMoves, allTransitions, chosen, findMove, layerMoves, withDefaults } from '../catalog/index.ts'
import { checkEffectUse } from '../catalog/effects/index.ts'
import { assetPath } from '../document/paths.ts'
import { allScenes, type Anim, type MoveUse, type Project, type Scene } from '../document/schema.ts'
import type { LayerMove, Move } from '../catalog/types.ts'
import { isKeyed } from './animate.ts'
import { in3D } from './camera.ts'
import { effectsFor } from './effects.ts'
import { chain, isOn } from './motion.ts'
import type { Engine } from './skia.ts'
import { layoutText } from './text.ts'

export type Broken = { rule: string; layer: string | null; /** Where it is, when no layer is to blame: the camera or the transition of a scene. */ scene?: string; problem: string; suggestion: string }

/** Everything that names something which does not exist or cannot be used. `edit` refuses these; `check` reports them. */
export function brokenUses(e: Engine, dir: string, p: Project): Broken[] {
  const out: Broken[] = [], effects = effectsFor(e, dir)
  const settings = (move: Move | LayerMove, m: MoveUse, scene: Scene, add: (rule: string, problem: string, suggestion: string) => void, text = '') => {
    let params: Record<string, unknown>
    try {
      params = withDefaults(move.params, m.params)
    } catch (err) {
      return add('move', `move "${m.move}": ${(err as Error).message}`, 'look it up with catalog')
    }
    const lacks = 'needs' in move ? move.needs?.(text.split(/\s+/).filter((w, i) => w && chosen(params.words as string, i)).join(' '), params) : null
    if (lacks) add('move', `move "${m.move}" ${lacks}`, 'look it up with catalog')
    for (const x of move.params) if (x.type === 'layer' && !params.back) {
      const id = params[x.name], l = scene.layers.find((y) => y.id === id)
      if (!id) add('move', `move "${m.move}" has no layer to go by`, `set its "${x.name}" to the id of a layer in the same scene`)
      else if (!l) add('move', `move "${m.move}" goes by layer "${id}", which is not in this scene`, `set its "${x.name}" to one that is`)
      else if (m.move === 'zoomTo' && !in3D(chain(scene, l))) add('move', `the camera cannot zoom to layer "${id}", because only 3D layers are seen through it`, 'set is3D on that layer or its group, and on everything that should grow along')
    }
  }
  const goodPath = (a: Anim<string>) => (isKeyed(a) ? a.keys.map((k) => k.v) : [a as string]).every((path) => {
    const made = e.ck.Path.MakeFromSVGString(path), ok = made !== null && !made.isEmpty()
    made?.delete()
    return ok
  })
  for (const [i, scene] of p.scenes.entries()) {
    const use = scene.transition, next = p.scenes[i + 1], move = use && allTransitions.find((x) => x.id === use.type)
    const add = (problem: string, suggestion: string) => out.push({ rule: 'transition', layer: null, scene: scene.id, problem: `scene "${scene.id}": ${problem}`, suggestion })
    if (!use) continue
    if (!move) {
      add(`there is no transition "${use.type}". Transitions: ${allTransitions.map((x) => x.id).join(', ')}`, 'look it up with catalog')
      continue
    }
    try {
      const params = withDefaults(move.params, use.params)
      if (params.shape === 'path' && !goodPath(params.path as string)) add('the shape of its transition is not a valid SVG path', 'use path data such as "M0 0 L100 0 L100 50 Z"')
    } catch (err) {
      add(`transition "${use.type}": ${(err as Error).message}`, 'look it up with catalog')
    }
    if (next && use.type === 'matchMove') for (const x of use.pairs) {
      const lost = !scene.layers.some((l) => l.id === x.from) ? [x.from, 'this scene'] : !next.layers.some((l) => l.id === x.to) ? [x.to, 'the next scene'] : null
      const from = scene.layers.find((l) => l.id === x.from), to = next.layers.find((l) => l.id === x.to)
      const away = from && !isOn(scene, from, Infinity) ? [x.from, 'ends before the cut'] : to && !isOn(next, to, 0) ? [x.to, 'begins after the cut'] : null
      if (away) add(`its match move cannot carry layer "${away[0]}", which ${away[1]} and so is not on screen there`, 'let the layer last to the cut, or take the pair out')
      if (lost) add(`its match move names layer "${lost[0]}", which is not in ${lost[1]}`, 'pair a layer of this scene with one of the next, or take the pair out')
    }
  }
  for (const scene of allScenes(p)) for (const m of scene.camera.moves) {
    const move = layerMoves.find((x) => x.id === m.move && x.for === 'camera'), add = (rule: string, problem: string, suggestion: string) => out.push({ rule, layer: null, scene: scene.id, problem: `camera of scene "${scene.id}": ${problem}`, suggestion })
    if (move) settings(move, m, scene, add)
    else add('move', `there is no camera move "${m.move}". Camera moves: ${layerMoves.filter((x) => x.for === 'camera').map((x) => x.id).join(', ')}`, 'look it up with catalog')
  }
  for (const s of [...(p.audio.music ? [p.audio.music] : []), ...p.audio.sounds]) {
    let there = false
    try {
      there = e.files.stamp(assetPath(dir, s.asset)) > 0
    } catch {}
    if (!there) out.push({ rule: 'sound', layer: null, problem: `no sound at "${s.asset}"`, suggestion: 'copy it in with import_asset and use the path it returns' })
  }
  for (const { l, scene } of allScenes(p).flatMap((scene) => scene.layers.map((l) => ({ l, scene })))) {
    const add = (rule: string, problem: string, suggestion: string) => out.push({ rule, layer: l.id, problem: `layer "${l.id}": ${problem}`, suggestion })
    if (l.type === 'text') {
      if (l.along && !goodPath(l.along.path)) add('path', 'the path that its text stands on is not a valid SVG path', 'use path data such as "M0 100C100 0 300 0 400 100"')
      if (l.font !== 'System' && !(l.font in p.fonts)) add('font', `no font "${l.font}". Fonts: ${['System', ...Object.keys(p.fonts)].join(', ')}`, 'add it with setProject fonts, or use one of those')
      else {
        const { missing, fontMissing } = layoutText(e, dir, p, l, 0)
        if (fontMissing) add('font', `font "${l.font}" has no readable file at ${p.fonts[l.font]}`, 'import the font file again')
        if (missing.length) add('characters', `no font has these characters: ${missing.map((c) => `U+${c.codePointAt(0)!.toString(16)}`).join(', ')}`, 'change the text or the font')
      }
    }
    if (l.body) {
      if (in3D(chain(scene, l))) add('body', 'physics works on the flat frame, and this is a 3D layer', 'turn off is3D on it and its groups, or take its body away')
      else if (l.body.shape === 'letters' && l.type !== 'text') add('body', `only text has letters; this is a ${l.type} layer`, 'use the shape box or circle')
      else if (l.type === 'adjustment') add('body', 'an adjustment covers the whole frame and cannot fall', 'take its body away')
    }
    for (const m of l.moves) {
      const move = findMove(m.move), forLayers = move && 'for' in move
      if (!move) add('move', `there is no move "${m.move}" for layers. Moves: ${[...(l.type === 'text' ? allMoves : []), ...layerMoves.filter((x) => x.for === 'layer')].map((x) => x.id).join(', ')}`, 'look it up with catalog')
      else if (forLayers && move.for === 'camera') add('move', `"${m.move}" moves the camera, not a layer`, 'put it in the camera of the scene: setScene with camera.moves')
      else if (!forLayers && l.type !== 'text') add('move', `"${m.move}" moves letters, so it is only for text layers; this is a ${l.type} layer`, 'use a move for layers, such as slide or pop')
      else if (forLayers && move.children && l.type !== 'group') add('move', `"${m.move}" is only for a group, whose layers it moves; this is a ${l.type} layer`, 'put the layers in a group and give it to that')
      else settings(move, m, scene, add, l.type === 'text' ? l.text.trim() : '')
    }
    for (const fx of l.effects) {
      const wrong = checkEffectUse(effects, fx)
      if (wrong) add('effect', wrong, 'look it up with catalog')
    }
    if (l.type === 'recording') {
      let there = false
      try {
        there = e.files.stamp(assetPath(dir, l.asset)) > 0
      } catch {}
      if (!there) add('asset', `no recording at "${l.asset}"`, 'copy it in with import_asset and use the path it returns')
    }
    if (l.type === 'image' || (l.type === 'particles' && l.shape === 'image')) {
      let ok = false
      try {
        ok = l.asset !== null && e.image(assetPath(dir, l.asset)) !== null
      } catch {}
      if (!ok) add('asset', l.asset === null ? 'its particles have no picture' : `no picture at "${l.asset}"`, 'copy it in with import_asset and use the path it returns')
    }
    if (l.type === 'shape' && l.shape === 'path' && !goodPath(l.path)) add('path', 'its path is not a valid SVG path', 'use path data such as "M0 0 L100 0 L100 50 Z"')
    for (const m of l.masks) if (!goodPath(m.path)) add('path', `mask "${m.id}" is not a valid SVG path`, 'use path data such as "M0 0 L100 0 L100 50 Z"')
  }
  return out
}
