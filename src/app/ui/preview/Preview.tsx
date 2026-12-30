import { useEffect, useRef, useState } from 'react'
import { projectDuration } from '../../../document/schema.ts'
import { run, tip } from '../actions.ts'
import { Ask } from '../Ask.tsx'
import { IconButton } from '../icons.tsx'
import { get, heard, introduce, project, set, shownZoom, useApp } from '../state.ts'
import { drag } from '../drag.ts'
import { startWorker } from '../worker.ts'
import { hit } from './geometry.ts'
import { pressTool, toolNow } from './draw.ts'
import { aimed, caretAt, enter, framePoint, type Live, menuAt, NOTHING, openGroup, press } from './move.ts'
import { Overlay } from './Overlay.tsx'
import { TextEdit, typingField } from './TextEdit.tsx'

export function Preview() {
  return (
    <main>
      <Stage />
      <Transport />
    </main>
  )
}

function Stage() {
  const stage = useRef<HTMLDivElement>(null), frame = useRef<HTMLDivElement>(null)
  const dir = useApp((s) => s.shared!.dir), width = useApp((s) => project(s)!.width), height = useApp((s) => project(s)!.height)
  const k = useApp(shownZoom), pan = useApp((s) => s.pan)

  useEffect(() => {
    const canvas = document.createElement('canvas')
    canvas.setAttribute('aria-label', 'Preview')
    frame.current!.prepend(canvas)
    const end = startWorker(canvas, dir, heard)
    introduce()
    return () => (end(), canvas.remove())
  }, [dir])
  useEffect(() => {
    const watch = new ResizeObserver(([e]) => set({ room: [e!.contentRect.width, e!.contentRect.height] }))
    watch.observe(stage.current!)
    // Pinching arrives as a wheel with ⌃. React cannot stop the page from reacting to it as well, so this listens directly.
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const { pan: [x, y] } = get()
      if (!e.ctrlKey) return set({ pan: [x - e.deltaX, y - e.deltaY] })
      const box = stage.current!.getBoundingClientRect(), from = shownZoom(), to = Math.min(8, Math.max(0.05, from * Math.exp(-e.deltaY / 100)))
      const [px, py] = [e.clientX - box.x - box.width / 2, e.clientY - box.y - box.height / 2] // stays under the pointer
      set({ zoom: to, pan: [px - ((px - x) * to) / from, py - ((py - y) * to) / from] })
    }
    const el = stage.current!
    el.addEventListener('wheel', wheel, { passive: false })
    return () => (watch.disconnect(), el.removeEventListener('wheel', wheel))
  }, [])

  const [live, setLive] = useState<Live>(NOTHING), show = (x: Partial<Live>) => setLive((old) => ({ ...old, ...x }))
  const tool = useApp(toolNow), aim = useApp((s) => s.aim !== null), begin = (e: React.PointerEvent) => (toolNow() === 'select' ? press : pressTool)(e, frame.current!, show)
  const down = (e: React.PointerEvent) => {
    if ((e.target as Element).closest('.ask')) return
    const { aim } = get(), found = aim && aimed(e, frame.current!)
    if (aim && toolNow() === 'select') {
      if (e.button !== 0) return
      if (!found) return set({ message: 'That is no layer that can be chosen here. Click another one, or press Escape.' })
      set({ aim: null, message: null })
      show({ hover: null })
      return aim.take(found)
    }
    const field = typingField(), at = field && caretAt(framePoint(e, frame.current!))
    if (!field) return begin(e)
    if (at === null) return field.blur(), begin(e)
    field.setSelectionRange(at, at)
    drag(e, { cursor: 'text', end() {}, move(_x, _y, m) {
      const to = caretAt(framePoint(m, frame.current!), true) ?? at!
      field.setSelectionRange(Math.min(at!, to), Math.max(at!, to))
    } })
  }
  const over = (e: React.PointerEvent) => {
    const s = get(), p = project(s)
    if (s.pen && !e.buttons) set({ pen: { ...s.pen, to: framePoint(e, frame.current!) } })
    const onStage = !(e.target as Element).closest('.ask, [data-handle]')
    const hover = s.aim ? aimed(e, frame.current!) : e.buttons || toolNow(s) !== 'select' || s.shaping || s.playing || s.editing || !p || !onStage ? null : hit(s.quads, framePoint(e, frame.current!), p, openGroup(p, s.selection))
    if (hover !== live.hover) show({ hover })
  }

  return (
    <div
      className="stage" data-tool={aim && tool === 'select' ? 'aim' : tool} ref={stage} onPointerDown={down} onPointerMove={over} onPointerLeave={() => show({ hover: null })}
      onContextMenu={(e) => menuAt(e, frame.current!)}
      onDoubleClick={(e) => tool === 'select' && !aim && !typingField() && !(e.target as Element).closest('.ask') && enter(e, frame.current!)} onMouseDown={(e) => typingField() && e.preventDefault()}
    >
      <div className="frame" ref={frame} style={{ width: width * k, height: height * k, transform: `translate(-50%, -50%) translate(${pan[0]}px, ${pan[1]}px)` }}>
        <Overlay live={live} />
        <TextEdit />
      </div>
      <Ask />
    </div>
  )
}

const clock = (t: number) => `${String(Math.floor((t + 1e-6) / 60)).padStart(2, '0')}:${(Math.floor(((t + 1e-6) % 60) * 100) / 100).toFixed(2).padStart(5, '0')}`

function Transport() {
  const t = useApp((s) => s.t), p = useApp(project)!, playing = useApp((s) => s.playing), loop = useApp((s) => s.loop), blur = useApp((s) => s.blur), quality = useApp((s) => s.quality), zoom = useApp((s) => s.zoom), k = useApp(shownZoom), snap = useApp((s) => s.snap)
  const levels = [0.25, 0.5, 1, 2]
  return (
    <div className="trans">
      <span className="tc"><b>{clock(t)}</b> / {clock(projectDuration(p))}</span>
      <span className="mid">
        <IconButton icon="first" tip={tip('first')} onClick={() => run('first')} />
        <IconButton icon="back" tip={tip('back')} onClick={() => run('back')} />
        <IconButton icon={playing ? 'pause' : 'play'} tip={playing ? 'Stop (Space)' : 'Play (Space)'} className="play" onClick={() => run('play')} />
        <IconButton icon="next" tip={tip('next')} onClick={() => run('next')} />
        <IconButton icon="loop" tip={tip('loop')} on={loop} onClick={() => run('loop')} />
      </span>
      <span className="end">
        <IconButton icon="snap" tip={tip('snap')} on={snap} onClick={() => run('snap')} />
        <button type="button" className="chip" title={tip('blur')} aria-pressed={blur} onClick={() => run('blur')}>Motion blur {blur ? 'on' : 'off'}</button>
        <select className="chip" title="Size of the frames while playing. Lower it when playback stutters." aria-label="Quality while playing" value={quality} onChange={(e) => (set({ quality: Number(e.target.value) as 1 }), e.target.blur())}>
          <option value={1}>Full</option>
          <option value={0.5}>Half</option>
          <option value={0.25}>Quarter</option>
        </select>
        <select className="chip" title="Zoom (⌘+ and ⌘−, or pinch)" aria-label="Zoom" value={zoom} onChange={(e) => (set({ zoom: e.target.value === 'fit' ? 'fit' : Number(e.target.value), pan: [0, 0] }), e.target.blur())}>
          <option value="fit">Fit {zoom === 'fit' ? `${Math.round(k * 100)}%` : ''}</option>
          {(zoom === 'fit' || levels.includes(zoom) ? levels : [...levels, zoom].sort((a, b) => a - b)).map((z) => <option key={z} value={z}>{Math.round(z * 100)}%</option>)}
        </select>
      </span>
    </div>
  )
}
