import { copy, copyScene, freshId, group, idsOf, paste, remove, sceneOf, slide, split, stagger, take, type Taken, tops, trim, ungroup } from '../../../document/arrange.ts'
import type { Command } from '../../../document/commands.ts'
import { pasteKeys, takeKeys, type TakenKeys } from '../../../document/picked.ts'
import { allLayers, allScenes, type Layer, OVERLAY, type RecordingLayer, type Project, type Scene, sceneStart } from '../../../document/schema.ts'
import { type Pt, sceneAt } from '../../../engine/render.ts'
import { countKeys, deleteKeys, pick } from '../curves/pick.ts'
import { bounds, onPlane } from '../preview/geometry.ts'
import { list } from '../setting.ts'
import { removeSound } from '../sound/sounds.ts'
import { type AppState, commit, draft, get, project, select, set, setTime } from '../state.ts'

/** The scene under the playhead. */
const sceneNow = (s: AppState = get()): Scene | null => (s.shown ? (sceneAt(s.shown, s.t)?.scene ?? null) : null)
/** What the timeline shows and what new layers go into: the scene under the playhead, or what is across all scenes. */
export const currentScene = (s: AppState = get()): Scene | null => (s.across && s.shown?.scenes.length ? s.shown.overlay : sceneNow(s))

type Chosen = { p: Project; scene: Scene; layers: Layer[]; ids: string[]; /** The playhead in seconds of the scene. */ t: number }
/** The selected layers that may be changed. Null when there are none. */
function chosen(): Chosen | null {
  const s = get(), p = project(s), scene = p && sceneOf(p, s.selection[0])
  if (!scene) return null
  const layers = s.selection.flatMap((id) => scene.layers.find((l) => l.id === id && !l.locked) ?? [])
  return layers.length ? { p, scene, layers, ids: layers.map((l) => l.id), t: s.t - sceneStart(p, scene.id) } : null
}
type Made = Command[] | { commands: Command[]; ids: string[] }
/** Makes a change with the selected layers, and selects what came out of it. */
function edit(name: string, make: (c: Chosen) => Made) {
  const c = chosen()
  if (!c) return
  const made = make(c), commands = Array.isArray(made) ? made : made.commands
  if (!commands.length) return
  draft(commands, `${name} ${list(c.layers)}`)
  if (!Array.isArray(made)) select(made.ids)
  return commit()
}
/** Moves or trims each selected layer to the playhead. */
const each = (name: string, make: (c: Chosen, l: Layer) => Command[]) => edit(name, (c) => c.layers.filter((l) => tops(c.scene, c.ids).includes(l.id)).flatMap((l) => make(c, l)))

export const duplicate = () => edit('Copy', ({ p, scene, ids }) => copy(p, tops(scene, ids)))
/** Deletes the selected keyframes, or else the selected layers. */
export const deleteChosen = () => (get().picked.length ? deleteKeys() : get().sound ? removeSound(get().sound!) : edit('Delete', ({ p, ids, t }) => remove(p, ids, t)))
export const startHere = () => each('Move', ({ p, t }, l) => slide(p, [l.id], t - l.start))
export const endHere = () => each('Move', ({ p, t }, l) => slide(p, [l.id], t - l.end))
export const trimHere = (side: 'start' | 'end') => {
  const before = chosen()?.layers ?? []
  void each('Trim', ({ p, t }, l) => trim(p, l.id, side, t))
  if (side === 'end') tellLong(before)
}
/** Says so when a recording was made longer than its film. `before` is how the layers were. */
export function tellLong(before: Layer[]) {
  const s = get(), p = project(s)!, over = allLayers(p).find((l) => l.type === 'recording' && before.some((b) => b.id === l.id && b.end < l.end) && l.end - filmEnd(l) > 0.5 / p.fps)
  if (over) set({ message: `“${over.name || over.id}” is over before its layer ends. Its last picture stays until then.` })
}
/** When a recording has shown all of its film, in seconds of the scene. */
export function filmEnd(l: RecordingLayer): number {
  const s = get(), seconds = s.recordings[`${s.shared!.dir}/${l.asset}`]?.seconds
  return seconds ? l.start + (seconds - l.from) / l.speed : Infinity
}
export const cutInTwo = () => edit('Cut in two:', ({ p, scene, ids, t }) => split(p, tops(scene, ids), t))
export const staggerLayers = (frames: number) => edit('Stagger', ({ p, scene, ids }) => stagger(p, tops(scene, ids), frames / p.fps))
export const groupLayers = () => edit('Group', ({ p, ids, t }) => {
  // The new group turns around the middle of what is in it.
  const quads = get().quads.filter((q) => ids.includes(q.id)), [l, top, r, b] = quads.length ? bounds(quads) : [0, 0, 0, 0], centre: Pt = [(l + r) / 2, (top + b) / 2]
  const made = group(p, ids, t, (quads[0] && onPlane(quads[0].parent, centre)) ?? [0, 0])
  set({ open: new Set([...get().open, ...made.ids]) })
  return made
})
export const ungroupLayers = () => edit('Ungroup', ({ p, ids, t }) => ungroup(p, ids, t))
export const selectAll = () => select((currentScene()?.layers ?? []).filter((l) => !l.parent && !l.locked).map((l) => l.id))

/** Stays when another project is opened. */
let clipboard: { layers: Taken } | { keys: TakenKeys } | null = null
/** Copies the selected keyframes, or else the selected layers. */
export function copyChosen() {
  const c = chosen(), { picked } = get(), layers = c && take(c.p, c.ids)
  if (picked.length) clipboard = { keys: takeKeys(project()!, picked) }
  else if (layers) clipboard = { layers }
}
export const cutChosen = () => (copyChosen(), deleteChosen())
/** Layers come back at their own time, keyframes at the playhead. */
export function pasteCopied() {
  const p = project(), scene = currentScene()
  if (!p || !scene || !clipboard) return
  if ('keys' in clipboard) {
    const { commands, refs } = pasteKeys(p, clipboard.keys, get().selection.filter((id) => scene.layers.some((l) => l.id === id && !l.locked)), get().t - sceneStart(p, scene.id))
    if (!commands.length) return
    draft(commands, `Paste ${countKeys(refs.length)}`)
    pick(refs)
    return commit()
  }
  const { commands, ids } = paste(p, scene.id, clipboard.layers)
  draft(commands, `Paste ${ids.length === 1 ? 'a layer' : `${ids.length} layers`}`)
  select(ids)
  return commit()
}

// ---------- scenes
export const sceneName = (p: Project, id: string) => (id === OVERLAY ? 'Across all scenes' : allScenes(p).find((s) => s.id === id)?.name || `Scene ${p.scenes.findIndex((s) => s.id === id) + 1}`)
/** “Hook to Handoff”. */
export const cutName = (p: Project, id: string) => `${sceneName(p, id)} to ${sceneName(p, p.scenes[p.scenes.findIndex((s) => s.id === id) + 1]!.id)}`
/** The scene whose end is nearest to the playhead, if another one follows. */
export function nearestCut(): string | null {
  const p = project()!, { t } = get(), off = (s: Scene) => Math.abs(sceneStart(p, s.id) + s.duration - t)
  return p.scenes.slice(0, -1).toSorted((a, b) => off(a) - off(b))[0]?.id ?? null
}
/** Shows how a scene leads to the next one: in the settings, and halfway through on the preview. */
export function openCut(id: string) {
  const p = project()!, scene = p.scenes.find((s) => s.id === id)
  if (!scene) return
  select([])
  set({ cut: id, across: false })
  setTime(sceneStart(p, id) + scene.duration)
}
export function toggleAcross() {
  const { across } = get()
  select([])
  set({ across: !across })
}
/** Goes to the start of a scene, and shows its settings. */
export function goToScene(id: string) {
  select([])
  set({ across: false })
  goInto(allScenes(project()!).find((s) => s.id === id)!, 0)
}
/** Goes to a time within a scene. Scenes can begin and end between two frames, and the nearest frame can belong to another one. */
export function goInto(scene: Scene, t: number) {
  const p = project()!, start = sceneStart(p, scene.id), from = (t: number) => Math.ceil(t * p.fps - 1e-4)
  setTime(Math.min(from(start + scene.duration) - 1, Math.max(from(start), Math.round((start + t) * p.fps))) / p.fps)
}
async function sceneChange(commands: Command[], label: string, go?: string) {
  draft(commands, label)
  if (go) goToScene(go)
  await commit()
}
export function addScene() {
  const p = project()!, now = sceneNow(), n = p.scenes.length + 1, id = freshId(idsOf(p), `s${n}`)
  return sceneChange([{ op: 'addScene', index: now ? p.scenes.indexOf(now) + 1 : 0, scene: { id, name: `Scene ${n}`, duration: 3, ...(now && { background: now.background }) } }], 'Add a scene', id)
}
export function duplicateScene(id: string) {
  const p = project()!, made = copyScene(p, id)
  return sceneChange(made.commands, `Copy “${sceneName(p, id)}”`, made.id)
}
export const deleteScene = (id: string) => sceneChange([{ op: 'removeScene', scene: id }], `Delete “${sceneName(project()!, id)}”`)
