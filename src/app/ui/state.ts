import { useSyncExternalStore } from 'react'
import { type CatalogEntry, entries } from '../../catalog/index.ts'
import { applyCommands, type Command } from '../../document/commands.ts'
import { existing, type KeyRef } from '../../document/picked.ts'
import type { Knot, Outline } from '../../document/outline.ts'
import { allLayers, projectDuration, type Project } from '../../document/schema.ts'
import { type Pt, type Quad, sceneAt } from '../../engine/render.ts'
import type { Caret } from '../../engine/text.ts'
import type { Broken, Exporting, FromWorker, Recordings, Shared, Units } from '../bridge.ts'
import type { Loaded } from './sound/player.ts'
import { post, renderFor } from './worker.ts'

export type Tool = 'select' | 'text' | 'rect' | 'ellipse' | 'pen' | 'hand'
/** A drawn shape or a mask whose points can be changed. */
export type Shaping = {
  layer: string
  /** The id of the mask, or null for the shape itself. */
  mask: string | null
  /** It is the path that a text stands on. */
  along?: boolean
  /** The path that `outline` was read from. */
  path: string | null
  outline: Outline
  /** The chosen point: its part and its place in it. */
  knot: [part: number, index: number] | null
  /** While something is dragged: the outline, and where its points are on the frame. It is measured from the place that the layer had before. */
  held: { outline: Outline; place(p: Pt): Pt } | null
}
export type AppState = {
  /** False until the app has said whether a project is open. */
  ready: boolean
  shared: Shared | null
  /** A change that is on screen but not saved yet, such as a drag. */
  draft: { commands: Command[]; label: string } | null
  /** The project as you see it: the saved one with the draft on top. */
  shown: Project | null
  /** Ids of the selected layers. */
  selection: string[]
  /** The selected keyframes. */
  picked: KeyRef[]
  /** What cannot be shown as it should, such as a missing font. */
  broken: Broken[]
  /** Every effect, also the project's own. */
  effects: CatalogEntry[]
  /** The project's own effects that cannot run, and why. */
  effectErrors: { id: string; message: string }[]
  /** Counts up when files in assets/ or effects/ change. */
  files: number
  library: 'move' | 'effect' | 'file'
  /** Which moves the library shows. */
  part: 'text' | 'layer' | 'transition'
  /** The library shows new layers instead of effects. */
  fresh: boolean
  /** The floor, the walls and the bursts can be dragged on the preview. */
  forces: boolean
  /** The timeline and the settings show what is across all scenes. */
  across: boolean
  /** The scene whose way to the next one is shown in the settings. */
  cut: string | null
  /** The letter of the selected text whose own settings are shown. */
  letter: string | null
  /** The next click on the preview chooses one of these layers. */
  aim: { /** The button that asked. */ by: string; ids: ReadonlySet<string>; take(id: string): void } | null
  exporting: Exporting
  recordings: Recordings
  /** The sound files of the project that were read. */
  sounds: Record<string, Loaded>
  /** The selected sound. It is never selected together with layers. */
  sound: string | null
  /** Something from the library is being dragged: where the pointer is, what it would land on, and why it cannot. */
  carried: { name: string; x: number; y: number; ids: string[]; refusal: string | null; /** The scene after which a transition would come. */ cut?: string | null } | null
  units: Units
  /** The layers whose rows are open in the timeline. */
  open: ReadonlySet<string>
  /** The settings that were asked for by layer, with P, S, R or T. Without them a layer shows everything that is animated. */
  only: ReadonlyMap<string, readonly string[]>
  /** The timeline shows curves instead of bars, with this row ("layer/path") in front. */
  curves: boolean
  front: string | null
  /** Dragged things snap to what is near. */
  snap: boolean
  /** Where the right-click menu is open, and for which scene, if not for the selected layers. */
  menu: { x: number; y: number; scene?: string } | null
  /** Something that went wrong and that the user should know. */
  message: string | null
  /** The preview gave up drawing until you try again. */
  tired: boolean
  /** The playhead, in project seconds, always on a frame. */
  t: number
  playing: boolean
  /** Play the current scene over and over. */
  loop: boolean
  /** Show motion blur in the preview. */
  blur: boolean
  /** Size of the drawn frames while playing. A still frame is always drawn in full. */
  quality: 1 | 0.5 | 0.25
  zoom: number | 'fit'
  /** Width and height of the area around the frame, in screen pixels. */
  room: [number, number]
  /** How far the frame is moved from the middle, in screen pixels. */
  pan: [number, number]
  /** Where every layer stands in the frame that is on screen. */
  quads: Quad[]
  tool: Tool
  /** What you draw becomes a mask of the selected layer, or the path that its text stands on. */
  masking: false | 'mask' | 'path'
  /** Space is held down, which works like the hand. */
  space: boolean
  /** The line that the pen is drawing, in frame pixels, and where the pointer is. */
  pen: { knots: Knot[]; to: Pt | null } | null
  shaping: Shaping | null
  /** The text layer you are typing in on the preview, and the places for its cursor. */
  editing: string | null
  carets: Caret[]
}
let state: AppState = { ready: false, shared: null, draft: null, shown: null, selection: [], picked: [], broken: [], effects: entries().filter((x) => x.kind === 'effect'), effectErrors: [], files: 0, library: 'move', part: 'text', fresh: false, forces: false, across: false, cut: null, letter: null, aim: null, exporting: null, recordings: {}, sounds: {}, sound: null, carried: null, units: {}, open: new Set(), only: new Map(), curves: false, front: null, snap: true, menu: null, message: null, tired: false, t: 0, playing: false, loop: false, blur: false, quality: 1, zoom: 'fit', room: [0, 0], pan: [0, 0], quads: [], tool: 'select', masking: false, space: false, pen: null, shaping: null, editing: null, carets: [] }
const listeners = new Set<() => void>()

export const get = () => state
export function set(change: Partial<AppState>) {
  const old = state
  state = { ...state, ...change }
  if ('shared' in change || 'draft' in change) {
    state.shown = withDraft(state)
    state.selection = present(state.selection)
    if (state.picked.length) state.picked = state.shown ? existing(state.shown, state.picked) : []
    if (state.editing && !present([state.editing]).length) state.editing = null
    if (state.shaping && !present([state.shaping.layer]).length) state.shaping = null
  }
  if (state.sound && (state.selection.length || !state.shown || ![state.shown.audio.music, ...state.shown.audio.sounds].some((s) => s?.id === state.sound))) state.sound = null
  const [first] = state.selection
  if (first !== old.selection[0] && !('letter' in change)) state.letter = null
  // The timeline goes where the selection is.
  if (first && state.selection !== old.selection && state.shown) Object.assign(state, { cut: null, across: state.shown.overlay.layers.some((l) => l.id === first) })
  if (project(old) !== project() && project()) post({ type: 'project', project: project()! })
  if (old.editing !== state.editing) post({ type: 'editing', layer: state.editing })
  if (old.playing !== state.playing || old.quality !== state.quality || old.blur !== state.blur) sendView()
  for (const l of listeners) l()
}
export const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l))
/** Draws a component again whenever the picked value changes. Pick existing values; do not build new ones. */
export const useApp = <T,>(pick: (s: AppState) => T): T => useSyncExternalStore(subscribe, () => pick(state))

/** Leaves out layers that no longer exist. Gives the same list back when nothing is gone. */
function present(ids: string[]): string[] {
  const there = new Set(state.shown && allLayers(state.shown).map((l) => l.id))
  return ids.every((id) => there.has(id)) ? ids : ids.filter((id) => there.has(id))
}
export const select = (ids: string[]) => set({ selection: present([...new Set(ids)]), picked: [], editing: null, shaping: null, cut: null, aim: null, forces: false, sound: null })

function withDraft({ shared, draft }: AppState): Project | null {
  if (!shared || !draft) return shared?.project ?? null
  try {
    return applyCommands(shared.project, draft.commands)
  } catch {
    return shared.project // the draft no longer fits, for example because its layer is gone
  }
}
/** The project as it is shown now. */
export const project = (s: AppState = state): Project | null => s.shown

const MARGIN = 36
/** Screen pixels per project pixel; "fit" depends on the room there is. */
export function shownZoom(s: AppState = state): number {
  const p = project(s)
  return s.zoom !== 'fit' ? s.zoom : p ? Math.max(0.01, Math.min((s.room[0] - MARGIN) / p.width, (s.room[1] - MARGIN) / p.height)) : 1
}

const complain = (e: Error) => set({ message: e.message.replace(/^command \d+: /, '') })
/** Runs something that may fail, and shows why it did. */
export function attempt(job: () => Promise<unknown> | unknown): void {
  Promise.resolve().then(job).catch(complain)
}

// ---------- changes
/** Shows a change without saving it. Call it as often as you like while something is dragged. */
export const draft = (commands: Command[], label: string) => set({ draft: { commands, label } })
export const dropDraft = () => state.draft && set({ draft: null })
let saving: Promise<unknown> = Promise.resolve()
/** Saves what `draft` shows, as one undo step. */
export function commit(): Promise<void> {
  const mine = save()
  saving = Promise.all([saving, mine])
  return mine
}
/** Closes the field that you type in, and waits until all of it is saved. */
export async function settle(): Promise<void> {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  await saving
}
async function save(): Promise<void> {
  const mine = state.draft
  if (!mine) return
  try {
    await window.bridge.edit(mine.commands, mine.label)
  } catch (e) {
    complain(e as Error)
  }
  // The saved project has arrived by now. A newer draft stays.
  if (state.draft === mine) set({ draft: null })
}
/** Makes and saves a change. */
export const change = (commands: Command[], label: string) => (draft(commands, label), commit())

// ---------- time
const lastFrame = (p: Project) => Math.max(0, Math.round(projectDuration(p) * p.fps) - 1)
export function setTime(t: number) {
  const p = project()
  if (!p) return
  const at = Math.min(lastFrame(p), Math.max(0, Math.round(t * p.fps))) / p.fps
  post({ type: 'stop' })
  set({ t: at, playing: false })
  post({ type: 'show', t: at })
}
export const step = (frames: number) => setTime(state.t + frames / project()!.fps)
export function play() {
  const p = project()
  if (!p || !p.scenes.length || state.playing) return
  const at = sceneAt(p, state.t)!, start = state.t - at.t, from = !state.loop && state.t >= lastFrame(p) / p.fps - 1e-6 ? 0 : state.t
  set({ playing: true, quads: [], editing: null })
  post({ type: 'play', from, loop: state.loop ? [start, start + at.scene.duration] : null })
}
export const stop = () => state.playing && setTime(state.t)

function sendView() {
  post({ type: 'view', scale: state.playing ? state.quality : 1, blurSamples: state.blur ? 8 : 1 })
}
/** Tells a worker that has just started everything it needs. */
export function introduce() {
  const p = project()
  if (!p) return
  post({ type: 'project', project: p })
  sendView()
  post({ type: 'show', t: state.t })
}
export function heard(m: FromWorker) {
  if (m.type === 'drawn') {
    if (state.tired) set({ tired: false, message: null })
    if (state.playing) set({ t: m.t })
    else if (m.t === state.t) set({ quads: m.quads, carets: m.carets })
  } else if (m.type === 'ended') setTime(Infinity)
  else if (m.type === 'checked') set({ broken: m.broken, effects: m.effects, effectErrors: m.errors, units: m.units })
  else if (m.type === 'tired') set({ tired: true, message: m.message })
  else if (m.type === 'problem') set({ message: m.message })
}

export function connect() {
  window.bridge.onSettle(settle)
  window.bridge.onRecordings((recordings) => set({ recordings }))
  window.bridge.onExport((exporting) => set({ exporting }))
  addEventListener('message', (e) => e.source === window && e.data?.render && e.ports[0] && renderFor(e.data.render, e.ports[0]))
  window.bridge.onChanged((paths) => (post({ type: 'changed', paths }), set({ files: state.files + 1 })))
  window.bridge.onShared((shared) => {
    const same = shared?.dir === state.shared?.dir
    set({ shared, ready: true, ...(same ? {} : { draft: null, selection: [], picked: [], editing: null, tool: 'select', masking: false, pen: null, shaping: null, broken: [], units: {}, open: new Set(), only: new Map(), front: null, menu: null, across: false, cut: null, letter: null, aim: null, t: 0, playing: false, zoom: 'fit', pan: [0, 0], quads: [] }) })
    // The project may have become shorter.
    if (shared && same && !state.playing) setTime(state.t)
  })
}
