import { useLayoutEffect, useRef, useState } from 'react'
import { ACTIONS, type ActionName, run } from '../actions.ts'
import { attempt, project, set, useApp } from '../state.ts'
import { deleteScene, duplicateScene, staggerLayers } from './edit.ts'

const LAYER: (ActionName | null)[] = ['duplicate', 'copy', 'cut', 'paste', null, 'group', 'ungroup', null, 'startHere', 'endHere', 'trimStart', 'trimEnd', 'split', null, 'remove']
const close = () => set({ menu: null })

/** The right-click menu of layers and of scenes. */
export function Menu() {
  const menu = useApp((s) => s.menu), many = useApp((s) => (project(s)?.scenes.length ?? 0) > 1)
  return menu && (
    <Sheet key={`${menu.x} ${menu.y}`} x={menu.x} y={menu.y}>
      {menu.scene !== undefined ? (
        <>
          <Item label="Copy this scene" onPick={() => duplicateScene(menu.scene!)} />
          <Item label="Delete this scene" disabled={!many} onPick={() => deleteScene(menu.scene!)} />
        </>
      ) : (
        <>
          <Stagger />
          <hr />
          {LAYER.map((name, i) => (name ? <Item key={name} label={ACTIONS[name].label} keys={ACTIONS[name].keys[0]} onPick={() => run(name)} /> : <hr key={i} />))}
        </>
      )}
    </Sheet>
  )
}
function Sheet({ x, y, children }: { x: number; y: number; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    el.showPopover()
    el.style.left = `${Math.min(x, innerWidth - el.offsetWidth - 8)}px`
    el.style.top = `${Math.max(8, Math.min(y, innerHeight - el.offsetHeight - 8))}px`
  }, [x, y])
  const walk = (e: React.KeyboardEvent) => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key], all = [...ref.current!.querySelectorAll<HTMLElement>('input, button:enabled')]
    e.stopPropagation()
    if (!by) return
    e.preventDefault()
    all.at((all.indexOf(document.activeElement as HTMLElement) + by) % all.length)?.focus()
  }
  return <div ref={ref} popover="auto" className="menu" role="menu" onToggle={(e) => e.newState === 'closed' && close()} onKeyDown={walk}>{children}</div>
}
const Item = ({ label, keys, disabled, onPick }: { label: string; keys?: string; disabled?: boolean; onPick(): unknown }) => (
  <button type="button" role="menuitem" disabled={disabled} onClick={() => (close(), attempt(onPick))}><span>{label}</span>{keys && <kbd>{keys}</kbd>}</button>
)
function Stagger() {
  const [frames, setFrames] = useState('4'), n = Number(frames), several = useApp((s) => s.selection.length > 1)
  return (
    <form onSubmit={(e) => (e.preventDefault(), Number.isFinite(n) && (close(), attempt(() => staggerLayers(n))))}>
      <span>Stagger by</span>
      <input aria-label="Frames between them" title="In the order in which you selected them" inputMode="numeric" value={frames} disabled={!several} onChange={(e) => setFrames(e.target.value)} onFocus={(e) => e.target.select()} />
      <span>frames</span>
      <button type="submit" disabled={!several || !Number.isFinite(n)}>Do it</button>
    </form>
  )
}
