import { reveal, revealAnimated } from './curves/pick.ts'
import { finishPen, stepPen, toggleMask, useTool } from './preview/draw.ts'
import { toggleExport } from './Export.tsx'
import { pickFiles } from './library/add.ts'
import { endNudge, leave, nudge } from './preview/move.ts'
import { removeKnot } from './preview/points.ts'
import { typingField } from './preview/TextEdit.tsx'
import { addMarker } from './sound/sounds.ts'
import { copyChosen, cutInTwo, cutChosen, deleteChosen, duplicate, endHere, groupLayers, pasteCopied, selectAll, startHere, trimHere, ungroupLayers } from './timeline/edit.ts'
import { attempt, get, play, set, setTime, settle, shownZoom, step, stop } from './state.ts'

type Action = { label: string; keys?: string[]; run(): unknown }
const zoom = (by: number) => set({ zoom: Math.min(8, Math.max(0.05, shownZoom() * by)) })

/** Escape goes back one step at a time. */
function out() {
  const s = get()
  if (s.aim) set({ aim: null })
  else if (s.pen) set({ pen: null })
  else if (s.tool !== 'select' || s.masking) set({ tool: 'select', masking: false })
  else if (s.shaping) set({ shaping: null })
  else if (s.forces) set({ forces: false })
  else if (s.picked.length) set({ picked: [] })
  else if (s.across && !s.selection.length) set({ across: false })
  else leave()
}
/** Everything that has a name and a shortcut. Buttons, keys and menus all go through here. */
export const ACTIONS = {
  new: { label: 'New project', keys: ['⌘N'], run: () => set({ shared: null }) },
  open: { label: 'Open a project', keys: ['⌘O'], run: () => window.bridge.open() },
  undo: { label: 'Undo', keys: ['⌘Z'], run: () => (get().pen ? stepPen() : window.bridge.undo()) },
  redo: { label: 'Redo', keys: ['⇧⌘Z'], run: () => window.bridge.redo() },
  play: { label: 'Play or stop', keys: ['Space'], run: () => (get().playing ? stop() : play()) },
  first: { label: 'Go to start', keys: ['Home'], run: () => setTime(0) },
  last: { label: 'Go to end', keys: ['End'], run: () => setTime(Infinity) },
  back: { label: 'One frame back', keys: ['←', '⌘←'], run: () => step(-1) },
  next: { label: 'One frame on', keys: ['→', '⌘→'], run: () => step(1) },
  back10: { label: 'Ten frames back', keys: ['⇧←', '⇧⌘←'], run: () => step(-10) },
  next10: { label: 'Ten frames on', keys: ['⇧→', '⇧⌘→'], run: () => step(10) },
  loop: { label: 'Loop this scene', keys: ['L'], run: () => (stop(), set({ loop: !get().loop })) },
  blur: { label: 'Show motion blur', keys: ['B'], run: () => set({ blur: !get().blur }) },
  zoomIn: { label: 'Zoom in', keys: ['⌘+', '⌘='], run: () => zoom(1.25) },
  zoomOut: { label: 'Zoom out', keys: ['⌘-'], run: () => zoom(0.8) },
  out: { label: 'Out of the group, or select nothing', keys: ['Esc'], run: out },
  export: { label: 'Export', keys: ['⌘E'], run: () => toggleExport() },
  finish: { label: 'Finish drawing', keys: ['Enter'], run: () => (get().pen ? finishPen(false) : set({ shaping: null })) },
  select: { label: 'Select', keys: ['V'], run: () => useTool('select') },
  text: { label: 'Text', keys: ['⌘T'], run: () => useTool('text') },
  rect: { label: 'Rectangle. ⇧ makes a square, ⌥ draws from the middle', keys: [], run: () => useTool('rect') },
  ellipse: { label: 'Ellipse. ⇧ makes a circle, ⌥ draws from the middle', keys: [], run: () => useTool('ellipse') },
  pen: { label: 'Pen. Click for corners, drag for curves', keys: ['G'], run: () => useTool('pen') },
  picture: { label: 'Picture or recording', keys: [], run: () => pickFiles([0, 0]) },
  mask: { label: 'Mask. What you draw next hides the rest of the selected layer', keys: [], run: toggleMask },
  hand: { label: 'Hand. Space works like it while you hold it', keys: ['H'], run: () => useTool('hand') },
  marker: { label: 'Add a marker here', keys: ['M'], run: addMarker },
  snap: { label: 'Snapping. Hold ⌘ to drag without it', keys: ['N'], run: () => set({ snap: !get().snap }) },
  duplicate: { label: 'Copy right here', keys: ['⌘D'], run: duplicate },
  remove: { label: 'Delete', keys: ['⌫'], run: () => (get().pen ? stepPen() : get().shaping?.knot ? removeKnot() : deleteChosen()) },
  copy: { label: 'Copy', keys: ['⌘C'], run: copyChosen },
  cut: { label: 'Cut', keys: ['⌘X'], run: cutChosen },
  paste: { label: 'Paste', keys: ['⌘V'], run: pasteCopied },
  all: { label: 'Select all layers', keys: ['⌘A'], run: selectAll },
  group: { label: 'Group', keys: ['⌘G'], run: groupLayers },
  ungroup: { label: 'Ungroup', keys: ['⇧⌘G'], run: ungroupLayers },
  startHere: { label: 'Move the start to the playhead', keys: ['['], run: startHere },
  endHere: { label: 'Move the end to the playhead', keys: [']'], run: endHere },
  trimStart: { label: 'Trim the start to the playhead', keys: ['⌥['], run: () => trimHere('start') },
  trimEnd: { label: 'Trim the end to the playhead', keys: ['⌥]'], run: () => trimHere('end') },
  split: { label: 'Cut in two at the playhead', keys: ['⇧⌘D'], run: cutInTwo },
  stagger: { label: 'Stagger…', keys: [], run: () => get().selection.length && set({ menu: { x: innerWidth / 2 - 120, y: innerHeight / 2 - 160 } }) },
  showPosition: { label: 'Show position. ⇧ adds it to what is shown', keys: ['P'], run: () => reveal(['transform.x', 'transform.y'], false) },
  addPosition: { label: 'Show position too', keys: ['⇧P'], run: () => reveal(['transform.x', 'transform.y'], true) },
  showScale: { label: 'Show scale. ⇧ adds it to what is shown', keys: ['S'], run: () => reveal(['transform.scaleX', 'transform.scaleY'], false) },
  addScale: { label: 'Show scale too', keys: ['⇧S'], run: () => reveal(['transform.scaleX', 'transform.scaleY'], true) },
  showRotation: { label: 'Show rotation. ⇧ adds it to what is shown', keys: ['R'], run: () => reveal(['transform.rotation'], false) },
  addRotation: { label: 'Show rotation too', keys: ['⇧R'], run: () => reveal(['transform.rotation'], true) },
  showOpacity: { label: 'Show opacity. ⇧ adds it to what is shown', keys: ['T'], run: () => reveal(['transform.opacity'], false) },
  addOpacity: { label: 'Show opacity too', keys: ['⇧T'], run: () => reveal(['transform.opacity'], true) },
  showAnimated: { label: 'Show everything that is animated', keys: ['U'], run: revealAnimated },
  fit: { label: 'Fit the frame', keys: ['⌘0'], run: () => set({ zoom: 'fit', pan: [0, 0] }) },
} satisfies Record<string, Action>
export type ActionName = keyof typeof ACTIONS

export const run = (name: ActionName) => attempt(ACTIONS[name].run)
/** Name and shortcut, for a button's tooltip. */
export const tip = (name: ActionName) => {
  const { label, keys } = ACTIONS[name] as Action, [first, ...more] = label.split(/(?<=\.) /)
  return keys?.[0] ? [`${first!.replace(/\.$/, '')} (${keys[0]})`, ...more].join('. ') : label
}

const NAMES: Record<string, string> = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', ' ': 'Space', Backspace: '⌫', Delete: '⌫', Escape: 'Esc' }
/** The keys of an event as they are written in menus, such as ⇧⌘Z. */
export function keysOf(e: KeyboardEvent): string {
  // With ⌥ held, `key` is a special character; the physical key says what was meant.
  const plain = e.altKey && /^(Key|Digit)/.test(e.code) ? e.code.slice(-1) : e.altKey && e.code.startsWith('Bracket') ? (e.code === 'BracketLeft' ? '[' : ']') : e.key
  const name = NAMES[plain] ?? (plain.length === 1 ? plain.toUpperCase() : plain)
  return `${e.ctrlKey ? '⌃' : ''}${e.altKey ? '⌥' : ''}${e.shiftKey && name !== '+' ? '⇧' : ''}${e.metaKey ? '⌘' : ''}${name}`
}
export const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || (t instanceof HTMLInputElement && !['checkbox', 'range', 'button'].includes(t.type)))

export function connectKeys() {
  /** Space goes down: a short press plays, and dragging meanwhile moves the picture. */
  let space: { used: boolean } | null = null
  const letGo = () => {
    space = null
    if (get().space) set({ space: false })
  }
  /** The field that you typed something in since you went there. */
  let typed: EventTarget | null = null
  addEventListener('input', (e) => (typed = e.target), true)
  addEventListener('focusout', () => (typed = null), true)
  window.bridge.onMenu((name) => {
    if (!(name in ACTIONS)) return
    const field = document.activeElement
    if (!isTyping(field)) return run(name as ActionName)
    // The menu takes these keys away from the field, so it gets them back here.
    if ((name === 'undo' || name === 'redo') && typed === field) return void document.execCommand(name)
    void settle().then(() => run(name as ActionName))
  })
  addEventListener('keydown', (e) => {
    const keys = keysOf(e)
    if (e.defaultPrevented || isTyping(e.target)) return
    if ((keys === 'Space' || keys === 'Enter') && e.target instanceof HTMLButtonElement) return
    const way = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key]
    if (way && !e.metaKey && !e.altKey && !e.ctrlKey && get().selection.length && !get().playing) {
      e.preventDefault()
      return nudge(way[0] * (e.shiftKey ? 10 : 1), way[1] * (e.shiftKey ? 10 : 1))
    }
    if (keys === 'Space') {
      e.preventDefault()
      if (e.repeat) return
      if (get().playing) return run('play')
      space = { used: false }
      return set({ space: true })
    }
    const name = (Object.keys(ACTIONS) as ActionName[]).find((n) => (ACTIONS[n].keys as string[]).includes(keys))
    if (!name || (name === 'copy' && getSelection()?.isCollapsed === false)) return
    // Return answers Claude's question when nothing is being drawn.
    if (name === 'finish' && !get().pen && !get().shaping) return
    e.preventDefault()
    run(name)
  })
  // The Edit menu asks for these when it is used with the mouse.
  for (const name of ['copy', 'cut', 'paste'] as const) {
    const mine = () => !isTyping(document.activeElement) && getSelection()?.isCollapsed !== false
    addEventListener(`before${name}`, (e) => mine() && e.preventDefault())
    addEventListener(name, (e) => mine() && (e.preventDefault(), run(name)))
  }
  addEventListener('keyup', (e) => {
    if (e.key.startsWith('Arrow')) endNudge()
    if (e.key !== ' ' || !space) return
    const { used } = space
    letGo()
    if (!used) run('play')
  })
  addEventListener('blur', () => (endNudge(), letGo()))
  // A clicked button must not take the keyboard: Space should play, not press it again.
  addEventListener('mousedown', (e) => e.target instanceof Element && e.target.closest('button') && e.preventDefault())
  // Pressing anywhere else closes the field that is open, before the press itself can change what is selected.
  addEventListener('pointerdown', (e) => {
    if (space) space.used = true
    const field = document.activeElement
    // Text on the preview decides for itself: a press may just place its cursor.
    if (field === typingField() && e.target instanceof Element && e.target.closest('.stage')) return
    if (field instanceof HTMLElement && field !== document.body && !field.contains(e.target as Node)) field.blur()
  }, true)
}
