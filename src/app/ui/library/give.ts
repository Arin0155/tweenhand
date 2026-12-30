import { cursorShape } from '../../../catalog/cursor.ts'
import { type CatalogEntry, findMove } from '../../../catalog/index.ts'
import { freshId, idsOf } from '../../../document/arrange.ts'
import type { Command } from '../../../document/commands.ts'
import { allScenes, type Layer, type Project } from '../../../document/schema.ts'
import { in3D } from '../../../engine/camera.ts'
import { chain } from '../../../engine/motion.ts'

export type Entry = Pick<CatalogEntry, 'kind' | 'id' | 'name'>
export const newId = (taken: { id: string }[], like: string) => {
  let id = like
  for (let i = 2; taken.some((x) => x.id === id); i++) id = `${like}${i}`
  return id
}
const WORDS: Record<Layer['type'], string> = { text: 'a text', shape: 'a shape', image: 'a picture', recording: 'a recording', group: 'a group', adjustment: 'an adjustment layer', particles: 'particles' }
const sceneOf = (p: Project, l: Layer) => allScenes(p).find((s) => s.layers.some((x) => x.id === l.id))!

/** Why a layer cannot take a move or an effect. */
export function refusal(entry: Entry, l: Layer, p: Project): string | null {
  const name = `“${l.name || l.id}”`, move = entry.kind === 'move' ? findMove(entry.id) : undefined
  if (l.locked) return `${name} is locked`
  if (!move) return null
  if (!('for' in move)) return l.type === 'text' ? null : `${name} is ${WORDS[l.type]}, and “${entry.name}” is for text`
  if (move.children && l.type !== 'group') return `${name} is ${WORDS[l.type]}, and “${entry.name}” is for a group`
  return move.for === 'camera' && !in3D(chain(sceneOf(p, l), l)) ? `The camera only sees 3D layers. Turn on 3D for ${name} first` : null
}
/** Commands that give a move or an effect to layers, and the layers that have it then. A cursor becomes a pointer of its own that clicks them, and a zoom goes to the camera. */
export function giving(p: Project, layers: Layer[], { kind, id }: Entry, at: (l: Layer) => number): { commands: Command[]; ids: string[] } {
  const move = kind === 'move' ? findMove(id) : undefined, same = layers.map((l) => l.id)
  if (id === 'cursor' && move) {
    const k = p.height / 640, name = freshId(idsOf(p), 'cursor'), first = layers[0]!
    return { ids: [name], commands: [{ op: 'addLayer', scene: sceneOf(p, first).id, layer: cursorShape({
      id: name, start: first.start, transform: { x: Math.round(p.width * 0.3), y: Math.round(p.height * 0.35), scaleX: k, scaleY: k },
      moves: layers.map((l, i) => ({ id: i ? `cursor${i + 1}` : 'cursor', move: id, at: at(first) + i * 1.2, params: { to: l.id } })),
    }) }] }
  }
  if (move && 'for' in move && move.for === 'camera') {
    const l = layers[0]!, scene = sceneOf(p, l)
    return { ids: same, commands: [{ op: 'setScene', scene: scene.id, set: { camera: { moves: [...scene.camera.moves, { id: newId(scene.camera.moves, id), move: id, at: l.start + at(l), params: { to: l.id } }] } } }] }
  }
  return { ids: same, commands: layers.map((l) => ({ op: 'setLayer', layer: l.id, set: kind === 'move' ? { moves: [...l.moves, { id: newId(l.moves, id), move: id, at: at(l) }] } : { effects: [...l.effects, { id: newId(l.effects, id), effect: id }] } })) }
}
