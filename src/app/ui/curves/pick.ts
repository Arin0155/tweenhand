import { applyCommands, type Command } from '../../../document/commands.ts'
import { type KeyRef, movePicked, removePicked } from '../../../document/picked.ts'
import { allLayers, type Layer } from '../../../document/schema.ts'
import { drag } from '../drag.ts'
import { list } from '../setting.ts'
import { change, get, project, select, set } from '../state.ts'
import type { Lanes } from '../timeline/drags.ts'
import { marks } from '../sound/sounds.ts'
import { animated, snapTo, times } from '../timeline/view.ts'

const REACH = 6
export const keyName = (k: KeyRef) => `${k.layer}/${k.path} ${k.t.toFixed(4)}`
const without = (from: KeyRef[], gone: KeyRef[]) => {
  const names = new Set(gone.map(keyName))
  return from.filter((k) => !names.has(keyName(k)))
}
/** Selects keyframes. Their layers are selected too, instead of `base` or on top of it. */
export function pick(refs: KeyRef[], base = get().selection, add = false) {
  const layers = [...new Set(refs.map((r) => r.layer))]
  set({ picked: refs, selection: layers.every((id) => base.includes(id)) ? base : add ? [...new Set([...base, ...layers])] : layers, editing: null })
}
export const pickedLayers = (refs = get().picked) => allLayers(project()!).filter((l) => refs.some((r) => r.layer === l.id))
export const countKeys = (n: number) => (n === 1 ? 'a keyframe' : `${n} keyframes`)

/** A press on keyframes that lie on one spot: it picks them, and dragging moves everything that is picked. `per` is what a pixel up is worth for a setting. */
export function pressKeys(e: React.PointerEvent, v: Lanes, refs: KeyRef[], t: number, per?: (ref: KeyRef) => number, click?: () => void) {
  if (e.button !== 0) return
  e.stopPropagation()
  const s = get(), before = s.picked, was = without(refs, before).length === 0
  if (!was) pick(e.shiftKey ? [...before, ...without(refs, before)] : refs, s.selection, e.shiftKey)
  const done = () => {
    if (e.shiftKey) return was && pick(without(before, refs))
    pick(refs)
    click?.()
  }
  const p = project()!, locked = new Set(v.scene.layers.filter((l) => l.locked).map((l) => l.id)), moving = get().picked.filter((r) => !locked.has(r.layer)), layers = pickedLayers(moving)
  if (!moving.length || refs.some((r) => locked.has(r.layer))) return done()
  const targets = times(v.scene, new Set(layers.map((l) => l.id)), s.t - v.start, marks(p, v.start)), label = `Move ${countKeys(moving.length)} of ${list(layers)}`
  const fits = (commands: Command[]) => {
    try {
      return applyCommands(p, commands), true
    } catch {
      return false // such as an opacity above 100 %
    }
  }
  drag(e, {
    move(dx, dy, m) {
      // With ⇧ only the time or only the value changes.
      const [x, y] = !per ? [dx, 0] : m.shiftKey ? (Math.abs(dx) > Math.abs(dy) ? [dx, 0] : [0, dy]) : [dx, dy]
      const to = x ? snapTo([t], x / v.px, targets, s.snap && !m.metaKey ? REACH / v.px : 0, p.fps) : { dt: 0, at: null }
      const at = (y: number) => movePicked(p, moving, to.dt, y ? (now, ref) => rounded(now - y * per!(ref), per!(ref)) : undefined)
      let commands = at(y)
      if (!fits(commands)) {
        // As far as the setting goes.
        let [good, bad] = [0, y]
        for (let i = 0; i < 12; i++) fits(at((good + bad) / 2)) ? (good = (good + bad) / 2) : (bad = (good + bad) / 2)
        commands = at(good)
      }
      v.guide(to.at)
      set({ draft: { commands, label }, picked: moving.map((r) => ({ ...r, t: r.t + to.dt })) })
    },
    click: done, cancel: () => (v.guide(null), pick(before.length && was ? before : moving, s.selection)),
  })
  addEventListener('pointerup', () => v.guide(null), { once: true })
}
/** Only as many digits as a pixel can tell apart. */
function rounded(v: number, per: number): number {
  const digits = Math.max(0, Math.min(6, -Math.floor(Math.log10(Math.abs(per) || 1))))
  return Number(v.toFixed(digits))
}

/** Drags a box from an empty place, which picks the keyframes in it. They are found by their `data-keys`. */
export function pressEmpty(e: React.PointerEvent, area: HTMLElement, show: (box: DOMRect | null) => void) {
  const { picked, selection, curves } = get(), base = e.shiftKey ? picked : [], x = e.clientX, y = e.clientY
  drag(e, {
    move(dx, dy) {
      const box = new DOMRect(Math.min(x, x + dx), Math.min(y, y + dy), Math.abs(dx), Math.abs(dy))
      const inside = [...area.querySelectorAll<HTMLElement | SVGElement>('[data-keys]')].filter((k) => {
        const r = k.getBoundingClientRect(), cx = r.x + r.width / 2, cy = r.y + r.height / 2
        return cx > box.left && cx < box.right && cy > box.top && cy < box.bottom
      }).flatMap((k) => JSON.parse(k.dataset.keys!) as KeyRef[])
      show(box)
      pick([...base, ...without(inside, base)], selection, e.shiftKey)
    },
    end: () => show(null),
    // Without a selection there would be no curves left to look at.
    click: () => (picked.length ? set({ picked: [] }) : !curves && select([])),
    cancel: () => (show(null), pick(picked, selection)),
  })
}
export function deleteKeys() {
  const { picked } = get()
  return change(removePicked(project()!, picked), `Delete ${countKeys(picked.length)} of ${list(pickedLayers())}`)
}

// ---------- which settings are shown
const MORE: Record<string, string[]> = { 'transform.x': ['transform.z'], 'transform.rotation': ['transform.rotateX', 'transform.rotateY'] }
const chosen = () => {
  const p = project()
  return p ? allLayers(p).filter((l) => get().selection.includes(l.id)) : []
}
/** Shows these settings of the selected layers, or hides them when they are all there is. `add` keeps what is shown already. */
export function reveal(paths: string[], add: boolean) {
  const s = get(), layers = chosen(), only = new Map(s.only), open = new Set(s.open), of = (l: Layer) => [...paths, ...(l.is3D ? (MORE[paths[0]!] ?? []) : [])]
  const now = (l: Layer) => (s.only.get(l.id) ?? (open.has(l.id) || s.curves ? animated(l) : [])), off = layers.every((l) => (add ? of(l).every((x) => now(l).includes(x)) : s.only.has(l.id) && now(l).join() === of(l).join()))
  for (const l of layers) {
    const next = add ? (off ? now(l).filter((x) => !of(l).includes(x)) : [...new Set([...now(l), ...of(l)])]) : off ? [] : of(l)
    if (next.length) only.set(l.id, next), open.add(l.id)
    else only.delete(l.id), open.delete(l.id)
  }
  set({ only, open })
}
/** Shows everything that is animated in the selected layers, or closes them when that is shown already. */
export function revealAnimated() {
  const s = get(), layers = chosen(), only = new Map(s.only), open = new Set(s.open), off = layers.every((l) => open.has(l.id) && !only.has(l.id))
  for (const l of layers) only.delete(l.id), off ? open.delete(l.id) : open.add(l.id)
  set({ only, open })
}
