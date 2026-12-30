import { useEffect, useState } from 'react'
import { allLayers, allScenes, sceneStart } from '../../../document/schema.ts'
import { wayOf } from '../worker.ts'
import type { Pt, Quad } from '../../../engine/render.ts'
import { project, shownZoom, useApp } from '../state.ts'
import { handlePoint, type Live } from './move.ts'
import { Forces } from './Forces.tsx'
import { PathEdit } from './PathEdit.tsx'

const CURSORS = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'], KNOB = 24, ROOM = 34
const middle = (q: Quad): Pt => [(q.corners[0][0] + q.corners[2][0]) / 2, (q.corners[0][1] + q.corners[2][1]) / 2]

/** The lines, handles and guides over the picture. Everything is measured in frame pixels; `px` is one pixel of the screen. */
export function Overlay({ live }: { live: Live }) {
  const quads = useApp((s) => s.quads), selection = useApp((s) => s.selection), editing = useApp((s) => s.editing), shaping = useApp((s) => s.shaping !== null), carried = useApp((s) => s.carried?.ids.join('\n'))?.split('\n'), p = useApp(project)!, k = useApp(shownZoom), px = 1 / k
  const chosen = quads.filter((q) => selection.includes(q.id)), one = selection.length === 1 && !editing && !shaping ? chosen[0] : undefined, locked = one && [...p.scenes, p.overlay].some((s) => s.layers.some((l) => l.id === one.id && l.locked))
  const hover = live.hover && !selection.includes(live.hover) ? quads.find((q) => q.id === live.hover) : undefined
  return (
    <svg className="ov" viewBox={`${-p.width / 2} ${-p.height / 2} ${p.width} ${p.height}`} aria-hidden="true">
      {hover && <polygon className="hover" points={hover.corners.join(' ')} />}
      {live.guides.map((g) => <line key={g.axis + g.at} className="guide" {...(g.axis === 'x' ? { x1: g.at, x2: g.at, y1: -p.height / 2, y2: p.height / 2 } : { y1: g.at, y2: g.at, x1: -p.width / 2, x2: p.width / 2 })} />)}
      {!shaping && chosen.map((q) => <polygon key={q.id} points={q.corners.join(' ')} />)}
      {live.box && <rect className="box" x={live.box[0]} y={live.box[1]} width={live.box[2] - live.box[0]} height={live.box[3] - live.box[1]} />}
      {one && <path className="an" d={`M${one.anchor[0] - 6 * px} ${one.anchor[1]}h${12 * px}M${one.anchor[0]} ${one.anchor[1] - 6 * px}v${12 * px}`} />}
      {one && !locked && <Handles q={one} px={px} />}
      {quads.filter((q) => carried?.includes(q.id)).map((q) => <polygon key={q.id} className="landing" points={q.corners.map((c) => c.join()).join(' ')} />)}
      {one && <Way id={one.id} />}
      <Preparing quads={quads} />
      <PathEdit />
      <Forces />
    </svg>
  )
}
/** Says on a recording how far its pictures are made. */
function Preparing({ quads }: { quads: Quad[] }) {
  const p = useApp(project)!, films = useApp((s) => s.recordings), dir = useApp((s) => s.shared!.dir), k = useApp(shownZoom)
  return allLayers(p).filter((l) => l.type === 'recording').map((l) => {
    const film = films[`${dir}/${l.asset}`], q = film && film.share < 1 && quads.find((x) => x.id === l.id)
    if (!q) return null
    const [x, y] = middle(q)
    return <text key={l.id} className="preparing" x={x} y={y} fontSize={12 / k}>{film.error ? 'Cannot be read' : `Preparing recording, ${Math.floor(film.share * 100)} %`}</text>
  })
}
/** Where a cursor goes: a line for each of its ways, at rest. */
function Way({ id }: { id: string }) {
  const p = useApp(project)!, busy = useApp((s) => s.playing || s.draft !== null), [ways, setWays] = useState<Pt[][]>([])
  useEffect(() => {
    const l = allLayers(p).find((x) => x.id === id), scene = allScenes(p).find((s) => s.layers.some((x) => x.id === id)), moves = l?.moves.filter((m) => m.move === 'cursor') ?? []
    if (busy) return
    if (!l || !scene || !moves.length) return setWays([])
    let gone = false
    const start = sceneStart(p, scene.id), last = start + scene.duration - 0.5 / p.fps, at = (t: number) => Math.min(last, start + l.start + t)
    void Promise.all(moves.map((m) => wayOf(id, at(m.at), at(m.at + m.duration)))).then((all) => gone || setWays(all), () => {})
    return () => void (gone = true)
  }, [p, id, busy])
  return !busy && ways.map((w, i) => <polyline key={i} className="way" points={w.join(' ')} />)
}
function Handles({ q, px }: { q: Quad; px: number }) {
  const [cx, cy] = middle(q), [tx, ty] = handlePoint(q, 4), up = Math.hypot(tx - cx, ty - cy) || 1, knob: Pt = [tx + ((tx - cx) / up) * KNOB * px, ty + ((ty - cy) / up) * KNOB * px]
  const angle = (Math.atan2(q.corners[1][1] - q.corners[0][1], q.corners[1][0] - q.corners[0][0]) * 180) / Math.PI
  const long = (a: number, b: number) => Math.hypot(q.corners[a]![0] - q.corners[b]![0], q.corners[a]![1] - q.corners[b]![1]) / px > ROOM
  const shown = [0, 1, 2, 3, ...(long(0, 1) ? [4, 6] : []), ...(long(0, 3) ? [5, 7] : [])]
  return (
    <>
      <line x1={tx} y1={ty} x2={knob[0]} y2={knob[1]} />
      <circle className="knob" cx={knob[0]} cy={knob[1]} r={4.5 * px} />
      <circle className="grip" data-handle="turn" cx={knob[0]} cy={knob[1]} r={10 * px} style={{ cursor: 'grab' }} />
      {shown.map((n) => {
        const [x, y] = handlePoint(q, n), way = Math.round((Math.atan2(y - cy, x - cx) * 4) / Math.PI + 8) % 4
        return (
          <g key={n} transform={`translate(${x} ${y}) rotate(${angle})`}>
            <rect x={-3.5 * px} y={-3.5 * px} width={7 * px} height={7 * px} />
            <rect className="grip" data-handle={n} x={-7 * px} y={-7 * px} width={14 * px} height={14 * px} style={{ cursor: CURSORS[way] }} />
          </g>
        )
      })}
    </>
  )
}
