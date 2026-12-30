import { newLayer } from '../../../catalog/particles.ts'
import type { Imported } from '../../../document/assets.ts'
import { freshId, idsOf } from '../../../document/arrange.ts'
import { addSound } from '../sound/sounds.ts'
import { applyCommands, type Command } from '../../../document/commands.ts'
import { allLayers, allScenes, type Layer, type Project, sceneStart } from '../../../document/schema.ts'
import type { Pt } from '../../../engine/render.ts'
import { drag } from '../drag.ts'
import { adding } from '../preview/draw.ts'
import { svgCommands } from '../../../document/svg.ts'
import { inside, pickable } from '../preview/geometry.ts'
import { framePoint } from '../preview/move.ts'
import { list } from '../setting.ts'
import { attempt, change, get, project, select, set } from '../state.ts'
import { currentScene, cutName, nearestCut, openCut } from '../timeline/edit.ts'
import { type Entry, giving, refusal } from './give.ts'

export type { Entry } from './give.ts'
/** Gives a move or an effect to layers, and selects what has it now. `at` says when a move begins, counted from the start of its layer. */
export async function addTo(layers: Layer[], entry: Entry, at: (l: Layer) => number = () => 0) {
  const { commands, ids } = giving(project()!, layers, entry, at)
  await change(commands, `Add ${entry.name} to ${list(layers)}`)
  select(ids)
}
/** The playhead as the layer counts it, or its start when the playhead is outside of it. */
function playhead(p: Project, l: Layer): number {
  const scene = allScenes(p).find((s) => s.layers.includes(l))!, own = get().t - sceneStart(p, scene.id) - l.start
  return own > 0 && own < (l.end ?? scene.duration) - l.start ? Number(own.toFixed(4)) : 0
}
const layersOf = (ids: string[]) => allLayers(project()!).filter((l) => ids.includes(l.id))
/** Puts a transition between a scene and the next one, and shows its settings. */
async function addTransition(scene: string, entry: Entry) {
  await change([{ op: 'setScene', scene, set: { transition: { type: entry.id } } }], `${entry.name} from ${cutName(project()!, scene)}`)
  openCut(scene)
}
/** Gives it to the selected layers that can take it. */
export function addToSelection(entry: Entry) {
  if (entry.kind === 'layer') return placeNew(entry.id)
  if (entry.kind === 'transition') {
    const scene = get().cut ?? nearestCut()
    return scene ? void addTransition(scene, entry) : set({ message: 'A transition goes between two scenes. Add another scene first, with the plus next to “Scenes”.' })
  }
  const p = project()!, chosen = layersOf(get().selection), able = chosen.filter((l) => !refusal(entry, l, p))
  if (!able.length) return set({ message: chosen.length ? `${refusal(entry, chosen[0]!, p)}.` : `Select a layer first, or drag “${entry.name}” onto one.` })
  void addTo(able, entry, (l) => playhead(p, l))
}

const under = (x: number, y: number) => document.elementFromPoint(x, y)
/** What is under the pointer: a layer on the preview or in the timeline, or the selected ones in the settings. */
function targets(e: PointerEvent): string[] {
  const el = under(e.clientX, e.clientY), row = el?.closest<HTMLElement>('[data-layer]'), s = get(), p = project(s)!
  if (row) return [row.dataset.layer!]
  if (el?.closest('.ins')) return s.selection
  if (!el?.closest('.stage')) return []
  // Always the layer that you see, also when it is in a group that is closed.
  const at = framePoint(e, document.querySelector('.frame')!), found = pickable(s.quads, p, null).findLast((x) => inside(x.quad, at))
  return found ? [found.quad.id] : []
}
/** The scene before the cut under the pointer: the mark on it, or the half of a scene that is next to it. */
function cutUnder(e: PointerEvent): string | null {
  const el = under(e.clientX, e.clientY), mark = el?.closest<HTMLElement>('[data-cut]'), tile = el?.closest<HTMLElement>('[data-scene]'), { scenes } = project()!
  if (mark) return mark.dataset.cut!
  if (!tile) return null
  const r = tile.getBoundingClientRect(), n = scenes.findIndex((s) => s.id === tile.dataset.scene) - (e.clientX < r.x + r.width / 2 ? 1 : 0)
  return scenes[n + 1] ? (scenes[n]?.id ?? null) : null
}
function carryTransition(e: React.PointerEvent, entry: Entry) {
  const drop = () => set({ carried: null })
  drag(e, {
    cursor: 'grabbing', cancel: drop,
    move: (_dx, _dy, m) => set({ carried: { name: entry.name, x: m.clientX, y: m.clientY, ids: [], refusal: project()!.scenes.length > 1 ? null : 'A transition needs two scenes', cut: cutUnder(m) } }),
    end(m) {
      const scene = cutUnder(m)
      drop()
      if (scene) void addTransition(scene, entry)
    },
  })
}
export function carry(e: React.PointerEvent, entry: Entry) {
  if (entry.kind === 'transition') return carryTransition(e, entry)
  if (entry.kind === 'layer') return carryOnto(e, entry.name, (at) => placeNew(entry.id, at))
  const look = (m: PointerEvent) => {
    const ids = targets(m), layers = layersOf(ids), refused = layers.map((l) => refusal(entry, l, project()!)).find((r) => r !== null) ?? null
    set({ carried: { name: entry.name, x: m.clientX, y: m.clientY, ids: refused ? [] : ids, refusal: refused } })
    return refused ? [] : layers
  }
  const drop = () => set({ carried: null })
  drag(e, {
    cursor: 'grabbing', move: (_dx, _dy, m) => void look(m), cancel: drop,
    end(m) {
      const p = project()!, layers = look(m)
      drop()
      if (!layers.length) return
      void addTo(layers, entry, (l) => playhead(p, l))
    },
  })
}

// ---------- new layers
/** Adds particles or an adjustment layer, where it belongs or around a point. A burst goes off at the playhead. */
export function placeNew(id: string, at: Pt | null = null) {
  const s = get(), p = project(s)!, scene = currentScene(s)
  if (!scene) return set({ message: 'Add a scene first, with the plus next to “Scenes”.' })
  const made = newLayer(id, p.width, p.height), key = freshId(idsOf(p), id), now = Math.min(s.t - sceneStart(p, scene.id), scene.duration - 1 / p.fps)
  const start = made.mode === 'burst' ? Number(Math.max(0, now).toFixed(4)) : 0
  void change(adding(p, scene, { ...made, id: key, start, ...(at && made.type === 'particles' && { transform: { x: Math.round(at[0]), y: Math.round(at[1]) } }) }), `Add “${made.name}”`).then(() => select([key]))
}

// ---------- files
export const isPicture = (path: string) => /\.(png|jpe?g|webp)$/i.test(path), isDrawing = (path: string) => /\.svg$/i.test(path)
export const isSound = (path: string) => /\.(wav|mp3|m4a)$/i.test(path)
export const isRecording = (path: string) => /\.(mov|mp4|m4v|webm)$/i.test(path)
const PICTURES = '.png,.jpg,.jpeg,.webp,.svg,.mov,.mp4,.m4v,.webm'
type File = { path: string; width: number; height: number; seconds?: number }
/** Puts pictures, recordings and the shapes of drawings on the frame around a point, no larger than most of it. */
async function placing(p: Project, pictures: File[], [x, y]: Pt): Promise<{ commands: Command[]; ids: string[] }> {
  const scene = currentScene(get()), commands: Command[] = [], ids: string[] = []
  let now = p
  if (scene) for (const [i, f] of pictures.entries()) {
    const name = f.path.split('/').at(-1)!.replace(/\.\w+$/, '')
    if (isDrawing(f.path)) {
      const made = svgCommands(now, scene.id, await window.bridge.drawing(f.path), name, [x + i * 40, y + i * 40], p.width / 8)
      commands.push(...made.commands)
      now = applyCommands(now, made.commands)
      ids.push(made.id)
      continue
    }
    const id = freshId(idsOf(now), isRecording(f.path) ? 'recording' : 'picture'), k = Math.min(1, (p.width * 0.8) / f.width, (p.height * 0.8) / f.height)
    const add = adding(now, allScenes(now).find((s) => s.id === scene.id)!, { ...(isRecording(f.path) ? { type: 'recording', end: Math.min(scene.duration, Math.max(1 / p.fps, f.seconds ?? scene.duration)) } : { type: 'image' }), id, name, asset: f.path, width: Math.round(f.width * k), height: Math.round(f.height * k), transform: { x: Math.round(x) + i * 40, y: Math.round(y) + i * 40 } })
    commands.push(...add)
    now = applyCommands(now, add)
    ids.push(id)
  }
  return { commands, ids }
}
/** “Rubik-VariableFont_wght.ttf” becomes “Rubik”. */
function fontName(path: string, taken: string[]): string {
  const name = path.split('/').at(-1)!.replace(/\.\w+$/, '').replace(/[-_ ]?(VariableFont.*|Variable|Regular)$/i, '').replace(/[-_]+/g, ' ').trim() || 'Font'
  let own = name
  for (let i = 2; taken.includes(own) || own === 'System'; i++) own = `${name} ${i}`
  return own
}
/** Copies files into the project. Pictures become layers at `at`, or only wait in the library without it. */
export const bringIn = (files: globalThis.File[], at: Pt | null, hear = at !== null) => attempt(async () => {
  const { added, refused } = await window.bridge.importFiles(files), p = project()!, fonts: Record<string, string> = {}
  for (const f of added) if (f.kind === 'font') fonts[fontName(f.path, [...Object.keys(p.fonts), ...Object.keys(fonts)])] = f.path
  const pictures = added.filter((f): f is Imported & File => f.kind !== 'font' && f.kind !== 'sound'), sounds = added.filter((f) => f.kind === 'sound'), placed = at ? await placing(p, pictures, at) : { commands: [], ids: [] }
  const commands: Command[] = [...(Object.keys(fonts).length ? [{ op: 'setProject', set: { fonts } } as const] : []), ...placed.commands]
  if (commands.length) await change(commands, `Add ${[...pictures.map((f) => f.path), ...Object.values(fonts)].map((f) => `“${f.split('/').at(-1)}”`).join(', ')}`)
  if (hear) for (const f of sounds) await addSound(f.path)
  if (hear && sounds.length) return void (refused.length && set({ message: refused.join(' ') }))
  if (placed.ids.length) select(placed.ids)
  else if (added.length) set({ library: 'file' })
  const lost = added.filter((f) => f.leftOut?.length).map((f) => `“${f.path.split('/').at(-1)}” came in without: ${f.leftOut!.join(', ')}.`)
  if (refused.length + lost.length) set({ message: [...refused, ...lost].join(' ') })
})
/** Shows the system's file picker. */
export function pickFiles(at: Pt | null) {
  const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: at ? PICTURES : `${PICTURES},.wav,.mp3,.m4a,.ttf,.otf` })
  input.onchange = () => void bringIn([...input.files!], at)
  input.click()
}
/** Files may fall anywhere on the window. On the preview, pictures become layers where they fell. */
export function connectDrops() {
  addEventListener('dragover', (e) => {
    e.preventDefault()
    if (e.dataTransfer) e.dataTransfer.dropEffect = e.dataTransfer.types.includes('Files') && get().shared ? 'copy' : 'none'
  })
  addEventListener('drop', (e) => {
    e.preventDefault()
    const files = [...(e.dataTransfer?.files ?? [])], frame = document.querySelector('.frame')
    if (files.length && frame) {
      const on = under(e.clientX, e.clientY)
      void bringIn(files, on?.closest('.stage') ? framePoint(e, frame) : null, !!on?.closest('.stage, .tl'))
    }
  })
}
/** A picture that is in the project already. It becomes a layer where it is let go, or in the middle. */
export const placeFile = (path: string, size: { width: number; height: number }, at: Pt = [0, 0]) => void attempt(async () => {
  if (isSound(path)) return addSound(path)
  const { commands, ids } = await placing(project()!, [{ path, ...(isRecording(path) ? await window.bridge.recording(path) : size) }], at)
  if (!ids.length) return set({ message: 'Add a scene first, with the plus next to “Scenes”.' })
  await change(commands, `Add “${path.split('/').at(-1)}”`)
  select(ids)
})
export const carryFile = (e: React.PointerEvent, path: string, size: { width: number; height: number }) => carryOnto(e, path.split('/').at(-1)!, (at) => placeFile(path, size, at))
function carryOnto(e: React.PointerEvent, name: string, place: (at: Pt) => void) {
  const drop = () => set({ carried: null })
  drag(e, {
    cursor: 'grabbing', cancel: drop,
    move: (_dx, _dy, m) => set({ carried: { name, x: m.clientX, y: m.clientY, ids: [], refusal: null } }),
    end(m) {
      drop()
      if (under(m.clientX, m.clientY)?.closest('.stage')) place(framePoint(m, document.querySelector('.frame')!))
    },
  })
}
