import { useEffect, useRef, useState } from 'react'
import { Export } from './Export.tsx'
import { IconButton } from './icons.tsx'
import { Start } from './Start.tsx'
import { Tools } from './Tools.tsx'
import { run, tip } from './actions.ts'
import { Carried, Library } from './library/Library.tsx'
import { Preview } from './preview/Preview.tsx'
import { Panel as Settings } from './settings/Panel.tsx'
import { project, set, useApp } from './state.ts'
import { Menu } from './timeline/Menu.tsx'
import { Scenes } from './timeline/Scenes.tsx'
import { Timeline } from './timeline/Timeline.tsx'
import { post } from './worker.ts'

type Panel = 'lib' | 'ins' | 'time'
const LIMITS: Record<Panel, [number, number]> = { lib: [180, 420], ins: [240, 460], time: [160, 640] }
const remembered = (): Record<Panel, number> => ({ lib: 232, ins: 288, time: 340, ...JSON.parse(localStorage.getItem('panels') ?? '{}') })

export function App() {
  const ready = useApp((s) => s.ready), open = useApp((s) => s.shared !== null), message = useApp((s) => s.message), tired = useApp((s) => s.tired), name = useApp((s) => project(s)?.name ?? 'Tweenhand')
  useEffect(() => void (document.title = name), [name])
  return (
    <>
      {ready && (open ? <Main /> : <Start />)}
      {message !== null && (
        <div className="message" role="alert">
          <span>{message}</span>
          {tired
            ? <button type="button" className="tb" onClick={() => (set({ message: null }), post({ type: 'again' }))}>Try again</button>
            : <button type="button" className="tb" onClick={() => set({ message: null })}>OK</button>}
        </div>
      )}
    </>
  )
}

function Main() {
  const [size, setSize] = useState(remembered), grip = useRef(0)
  /** The line between two panels, which can be dragged or moved with the arrow keys. */
  const edge = (p: Panel, label: string) => {
    const change = (v: number) => setSize((old) => {
      const next = { ...old, [p]: Math.min(LIMITS[p][1], Math.max(LIMITS[p][0], v)) }
      localStorage.setItem('panels', JSON.stringify(next))
      return next
    })
    const at = (e: React.PointerEvent) => (p === 'lib' ? e.clientX : p === 'ins' ? -e.clientX : -e.clientY)
    return (
      <div
        className={`edge edge-${p}`} role="separator" aria-label={label} aria-orientation={p === 'time' ? 'horizontal' : 'vertical'} aria-valuenow={size[p]} aria-valuemin={LIMITS[p][0]} aria-valuemax={LIMITS[p][1]} tabIndex={0}
        onPointerDown={(e) => ((grip.current = size[p] - at(e)), e.currentTarget.setPointerCapture(e.pointerId))}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && change(at(e) + grip.current)}
        onKeyDown={(e) => {
          const by = { ArrowLeft: p === 'ins' ? 10 : -10, ArrowRight: p === 'ins' ? -10 : 10, ArrowUp: 10, ArrowDown: -10 }[e.key]
          if (by) change(size[p] + by), e.stopPropagation()
        }}
      />
    )
  }
  return (
    <div className="win" style={{ gridTemplateRows: `44px minmax(0, 1fr) ${size.time}px`, gridTemplateColumns: `${size.lib}px minmax(0, 1fr) ${size.ins}px` }}>
      <Bar />
      <Problem />
      <aside className="lib">{edge('lib', 'Width of the library')}<Library /></aside>
      <Preview />
      <aside className="ins">{edge('ins', 'Width of the settings')}<Settings /></aside>
      <div className="time">{edge('time', 'Height of the timeline')}<Scenes /><Timeline /></div>
      <Menu />
      <Carried />
    </div>
  )
}

function Problem() {
  const problem = useApp((s) => s.shared!.problem)
  return problem && <div className="problem" role="alert"><b>This project cannot be read now.</b> {problem}. You see the last good version, and nothing is saved until the file is repaired.</div>
}

function Bar() {
  const name = useApp((s) => project(s)!.name), canUndo = useApp((s) => s.shared!.canUndo), canRedo = useApp((s) => s.shared!.canRedo)
  return (
    <header className="bar0">
      <Tools />
      <div className="title">{name}</div>
      <div className="right">
        <IconButton icon="undo" tip={tip('undo')} disabled={!canUndo} onClick={() => run('undo')} />
        <IconButton icon="redo" tip={tip('redo')} disabled={!canRedo} onClick={() => run('redo')} />
        <Export />
      </div>
    </header>
  )
}
